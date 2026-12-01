# Judge-test fixes, part 2b (2026-12-01): corrections to part 2

Kiro writes this code and its tests. A second reader went through part 2 and found places where its rules were loose or wrong. Where this file and part 2 differ, this file wins. If you have already built an item the old way, change it to match. Same working rules as part 2. Add a "Part 2b" section to `tasks.md` with one checked line per item.

## 0. One clean-up for names (used by A and B)

Before comparing names in A and B: lower case; "&" is "and"; a trailing 's is dropped ("Merridee's" is the one word "merridee"); other punctuation is removed; a leading "the" is dropped; a trailing LLC, Inc, Co, Corp, Ltd or Company is dropped.

A place word is: any word of the typed city or state; north, south, east, west; or a word in the last-word list in A.5 below.

## A. The owner's shorter name

- Rule 2 reads: "What the owner's name adds is either exactly one word, or a run of words whose FIRST word is exactly "of", "at" or "in"."
- Replace the sentence after rule 5 with: "When the answer's name is the SHORTER one, rules 1 to 5 are the whole test: if any of them fails, the name is not the owner, even where today's rule would say it is. When the answer's name is the LONGER one, nothing changes."
- A.5 last-word list, add: hill, springs, points, corner, corners, row, end, town, city, center, mills, bend, lake, river, hickory.
- Add to the "must NOT" table: "Music City" (Music City Roofing), "Five Points" (Five Points Pizza), "Berry Hill" (Berry Hill Dental), "Cool Springs" (Cool Springs Plumbing), "Old Hickory" (Old Hickory Hardware).
- Run every row of both tables with city Nashville, state TN, and the service equal to the last word of the owner's name.
- Stored reports: rule A is applied when an answer is read, so new checks get it in the score. A stored report keeps its stored score and "named" value. Only its list of other businesses drops the owner's shorter name.

## B. Two spellings, one row

- Rule 2's list of generic words is closed: bakery, cafe, restaurant, plumbing, shop, store, services, service, market, grill, bar, salon, studio, bookstore, books.
- Rule 3 is narrower: the two names have the same number of words and the same digits, and differ in exactly one word, where one spelling has a doubled letter and the other has that letter once ("merridee", "meridee"). That word is 7 or more characters in both. A changed letter or any other added letter never merges.
- New rule 4: one name is a single word of 7 or more letters that is not a place word. The other is exactly two words, and its first word is that same word or differs from it only by a doubled letter (rule 3). This is what merges "Merridee's" with "Meridee's Breadbasket".
- Add to "Never the same business": "Johnson Plumbing" and "Johnston Plumbing"; "Anderson Roofing" and "Andersen Roofing"; "Germantown" and "Germantown Cafe" when Germantown is a word of the typed city.
- Groups: a name joins a group only if it matches the group's first name (first in question order, then list order) AND is not a "never" pair with any name already in the group. "Perenn", "Perenn Bakery" and "Perenn Cafe": the Bakery joins Perenn; the Cafe then stays its own row.
- Places in "The other businesses AI named" are counted after merging, and the comparison with the AI's own numbering allows for merged entries.

## C. Street addresses

- A house number is a whole word made only of digits ("1st" and "5th" are not house numbers).
- Replace the EITHER part with: "EITHER the street word is followed by a comma, OR the name ends with a two-letter state code or a 5-digit ZIP code, OR the next word after the street word is the typed city, OR the house number is 3 or more digits, the street word is not "plaza" or "drive", and nothing follows it."
- Add to "Keep as names": "100 Oaks Plaza Dental", "5 Star Drive In", "4500 Harding Pike Animal Hospital".
- An address takes no place in a list: the entries after it move up, the owner's place included.

## E. Still answering

- The sentence is "{names} is still answering the other questions. This page updates by itself." ("are" for two or more). Assistants with no answer yet to the first question keep "{names} is still answering. This page updates by itself." as a separate sentence.
- An assistant with anything still pending is never shown as "didn't answer" (part 1, item 2).

## F. Exact sentences

- The button tip in `server/lib/grade-checks.js`: "Add a clear button such as "Call now" or "Call or visit us" near the top of your home page."
- The review tip: "It's fine to remind a customer what you did for them. Reviews that name the visit or the work help people and AI assistants understand what you do."
- The print step ends: "...or leave it with the customer at the end of the visit."
- New plurals to add: bookstores, markets, galleries. The other words in part 2's list are already on the lists; leave them.

## G. Wording

- The green row line in the health panel reads "This one's good. No changes needed." (straight apostrophe). Update line 113 of `test/health-drill.test.js` to match.
- `server/routes/rise.js`: "then press Confirm again." becomes "then tap Confirm again."
- "That's all for this report": the visible heading changes; the page title stays as it is.
- The sweep is for the whole word "press" (not "express" or "WordPress"), on public pages only. For contractions use the list in `test/final-read-fixes.test.js` item 19 and add: cannot, we are, it is, we will.

## H. The 404 page

- The page is the catch-all in `server/app.js`. The second link's text is "Check if AI can find your business".

## I. README numbers

- Also correct the numbers that follow from the default of 1: the sentence near line 227 ("asked up to 3 times...") and the call counts near line 353 (with 1 ask a check uses up to 3 Claude calls, and the total with all keys goes down by 2).
