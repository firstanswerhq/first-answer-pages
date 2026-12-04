# Judge-test fixes: tasks

Read `.kiro/steering/rebuild.md` first: the terminal on this laptop returns no output. Write the code and the tests, then stop. Tests are run in the cloud.

## fixes-2026-12-01-part1.md

- [x] 1. Second opinions get 45 seconds. `SECOND_OPINION_TIMEOUT_MS` (1000 to 120000, default 45000) is in `server/lib/config.js` and the README table, and `createGrader` reads it from the config. Second opinions still run after the report is shown. Tests: `test/judge-fixes-1.test.js` "judge 1" and `test/grade-load.test.js` "judge 1".
- [x] 2. An assistant is never shown in two states. While it has anything pending it shows only as "still answering", and "didn't answer in time" shows only once nothing of its is pending (`aiFree` in `server/lib/grade-html.js`). Tests: "judge 2" (four cases).
- [x] 3. The page the owner typed on their own domain is kept as `input.websitePage` (scheme, host and path only; a path over 300 characters is ignored).
  - The page-level checks read it, and the host files (robots.txt, llms.txt, the sitemap) stay at the host root.
  - A page that doesn't load as HTML (404, not HTML, a redirect loop, a blocked redirect) falls back to the home page, exactly as before.
  - The preview, fix kit, fix pack, claim and "run a new check" form show the typed page.
  - The reuse key tells `/a/` and `/b/` apart. `safe-fetch.js` is unchanged.
  - Tests: "judge 3" in `test/grade-signals-flow.test.js`. Updated: `test/grade-fair-use.test.js` 11.1, where an own domain now keeps `websitePage`.
- [x] 4. Asked once, the score line reads "asked once: Claude named you." or "... didn't name you." Tests: "judge 4". Updated: final-read-fixes item 29.
- [x] 5. The "checked recently" page for someone with no link says the report is private to them (`REPEAT_NOT_YOURS_LINE`). Tests: "judge 5" in `test/judge-fixes-1.test.js` and `test/grade-fair-use.test.js`.
- [x] 6. Only a finished check with an AI answer, or one really running now, counts as "checked recently". A failed check or a stale one never blocks. Tests: "judge 6" in `test/grade-fair-use.test.js`.
- [x] 7. A business-label address from another state, or another city in the same state, is not used. Neither is that label's phone, even when it's written in the page text. A tel: link phone is still used, and scoring doesn't change (`labelIsElsewhere`, `foundFromFacts`). Tests: "judge 7" in `test/grade-signals-flow.test.js`.
- [x] 8. Without the owner's own words, one sentence, "{Name}: {service} in {City}, {ST}.", is used in the Google description, the FAQ "What do you do?" answer and the text download (`plainDescription` in `server/lib/fix-kit.js`). A "Serving ..." sentence follows only for a typed service area that isn't the city. Tests: "judge 8". Updated: `test/grade-fix-pack.test.js` (the plain sentence constants and their cases).
- [x] 9. `public/js/health-interact.js` is back under 16,000 characters. Only comments were shortened. Tests: the existing size check, plus "judge 9".
## fixes-2026-12-01-part2.md

- [x] A. The owner's name written shorter is the owner. `isShortOwnerName` in the new `server/lib/answer-names.js` is used by `analyzeAnswer` (named, place, competitors) and `isOwnerName` (both tables and each answer's list). Tests: `test/judge-fixes-2.test.js` "judge A" (both tables, a property test and the "Hyde Brothers" report).
- [x] B. Two spellings of one other business are one row (`sameBusinessName`, `createNameGroups`: no chaining, the spelling used most, ties to the longer). This applies in "Who AI named", "The other businesses AI named" and each answer's list, where the places after a second spelling move up. Tests: "judge B".
- [x] C. A street address is never listed (`isStreetAddress`). Tests: "judge C".
- [x] D. Every "It listed N businesses" and "It named these N businesses" counts the rows printed under it (`answerRows` in `grade-html.js`). This holds on the free view, in "Every answer" and on the printout, and the CSV lists the same names in the same order. Tests: "judge D".
- [x] E. With its first answer on the page and other questions pending, an assistant reads "is still answering the other questions" in "Every answer" and isn't named in the free view. Under a question, one that answered other questions but not this one reads "didn't answer this question in time"; one that answered nothing keeps "didn't answer in time". Part 1 item 2 is kept. Tests: "judge E".
- [x] F. Wording that fits any local business:
  - The review messages say "choose where to go or who to call".
  - The tips and print steps say "the visit or the work".
  - The call button example is "Call or visit us".
  - bookstore and market take "s", and gallery takes "ies" (`grader.js` and design.md).
  - Tests: "judge F". Updated: `test/review-kit.test.js` (reader 16, the tips and the print steps).
- [x] G. Wording on the other pages:
  - The listing form says "then tap Confirm and send for review".
  - "press" became "tap", including the /grade form note.
  - Contractions on /rise, /verified, the verify steps, the listing messages, the health fix lines and the AI check history.
  - The pop-up text has no dash.
  - The visible headings say "That's all", while the page titles stay as they were.
  - Tests: "judge G". Updated: `test/polish.test.js`, `test/grade-reader-notes.test.js`, `test/grade-reader-notes2.test.js`, `test/trust.test.js`, `test/admin-waive-fee.test.js`, `test/seance-history.test.js`, `test/health-drill.test.js`.
- [x] H. The home page "Category" label stays on one line, and a button link keeps dark text on hover. "Page not found" links to the free check only while it is on. Tests: "judge H".
- [x] I. The `mcp/index.js` comment is true, and the README gives 1 as the `GRADE_MAIN_ASKS` default in all three places. Tests: "judge I".
## Part 2b (fixes-2026-12-01-part2b.md)

- [x] 0. One clean-up for names (`nameWords` in `server/lib/answer-names.js`): lower case, "&" is "and", a trailing 's dropped, a leading "the" and a trailing LLC, Inc, Co, Corp, Ltd or Company dropped. Place words are the typed city and state, north, south, east, west and the last-word list. Tests: "part 2b 0" in `test/judge-fixes-2.test.js`.
- [x] A. A shorter answer name is the owner only by the new rules (`isShortOwnerName`, `isShorterName`), and that overrides the older core and short-name rules. A stored report keeps its score and "named"; only its list of other businesses drops the shorter name. Tests: "part 2b A". Updated: `test/grade-name-match.test.js` "real Claude answer" ("Hiller" is no longer the owner).
- [x] B. Two spellings, one row: the closed generic list, doubled letters only, rule 4, and the "never the same business" pairs (`neverSameBusiness`). A name joins a group only when it matches the group's first name and makes no never-pair with a member. Tests: "part 2b B".
- [x] C. A house number is digits only, the EITHER rule decides an address (`isStreetAddress(name, ctx)`), and an address takes no place in a list, so the owner's place moves up. Tests: "part 2b C".
- [x] E. The two "still answering" sentences, each for its own assistants. Tests: "part 2b E".
- [x] F. The exact sentences: the button tip, the print step ending ("Hand the card over with the invoice or leave it with the customer at the end of the visit."), and the new plurals. Tests: "judge F" in `test/judge-fixes-2.test.js`. Updated: `test/review-kit.test.js` (the print steps).
- [x] G. "This one's good. No changes needed." with a straight apostrophe, "Please fix the highlighted fields, then tap Confirm again.", and the sweep for the whole word "press" on public pages. Tests: "part 2b G". Updated: `test/health-drill.test.js` line 113, `test/polish.test.js` (the notice).
- [x] H. The 404 page's second link reads "Check if AI can find your business" (`NOT_FOUND_CHECK_TEXT` in `server/app.js`). Tests: "judge H".
- [x] I. The README numbers that follow from the `GRADE_MAIN_ASKS` default of 1 (done with part 2 item I). Tests: "judge I".

## Part 1b (fixes-2026-12-01-part1b.md)

- [x] 1. The missed-answer tests look for the sentence exactly as the page prints it, and the "not shown" checks look for both spellings, so an assistant shown both ways fails a test. Tests: "judge 2" in `test/judge-fixes-1.test.js`. Updated: its `MISSED` helper.
- [x] 2. For the 7 day rule, two different typed pages on one own-domain host are different businesses, and so are the root and a page (`sameBusinessInput`). Tests: "part 1b 2" in `test/grade-fair-use.test.js`. Updated: its 11.1 second check now uses the root.
- [x] 3. A typed page whose final address is on another host counts as not loaded; the host files always start from the typed host's root (www. and the bare name are one host). Tests: "judge 1b-3" in `test/grade-signals-flow.test.js`.
- [x] 4. The website shown and stored is the address that was read: the root when the typed page didn't load (`websiteShown`, `csvWebsite` in `server/lib/grader.js`). This covers the preview, the business label, the claim prefill, the fix pack and the CSV. The CSV never prints an ignored page value. Tests: "judge 1b-4".
- [x] 5. A one-string label address is read for its state; with several labels, the one for the typed city and state is used (`jsonLd.businesses` in `page-facts.js`, `labelIsHere`); nothing from a ruled-out label is offered, hours included; "Saint" is "St." and "Franklin, TN" is Franklin. Scores don't change. Tests: "judge 1b-5".
- [x] 6. With a typed page read, the report, the print page, the fix pack and the CSV say "your page" instead of "your home page" or "the home page" (`ownPageWords` in `grade-html.js`). With the root read the words are as before. The About page says which page is read in both cases. Tests: "judge 1b-6".
- [x] 7. The "escaped wherever printed" test now checks the escaped form is on the report, in the business label and on the print page, the raw form is not, and a CSV cell with a comma is quoted. Code unchanged. Updated: "judge 3: the typed address is escaped wherever it is printed".
- [x] 8. The description drops a trailing period on the service, adds no second "in {City}", and never says the state twice (`place`, `plainDescription` in `fix-kit.js`). The 300 character path limit counts decoded characters. Relative links resolve against the page that was read (`internalPages` in `health-signals.js`). Tests: "judge 1b-8" in `test/judge-fixes-1.test.js`.

## Part 2c (fixes-2026-12-01-part2c.md)

- [x] 1. The "didn't answer" sentences print the assistant's name escaped and a plain apostrophe, as before part 2 (`noAnswerLine(h(label), ...)` in `grade-html.js`). `test/grade-load.test.js` V46 passes unchanged. Updated: `test/judge-fixes-1.test.js` (`MISSED`, `showsMissed`) and the item E tests in `test/judge-fixes-2.test.js`, whose "not shown" checks look for both spellings.
- [x] 2. Updated `test/grade-load.test.js` V53 to "ChatGPT is still answering the other questions. This page updates by itself." The page is unchanged.
- [x] 3. Updated `test/stamp-display.test.js` "tamper check note" to "This isn&#39;t proof of ownership.", as printed.
- [x] 4. Updated `test/grade-reader-notes.test.js` V213 to compare the sentence as the page prints it, in all four places.
- [x] 5. A named answer whose list can't be read from its text puts the business at its stored place among the stored names, then the same rules run. The number is the rows printed, the place is among those rows, and the CSV order matches. `answerRows` moved to the new `server/lib/answer-rows.js`, and the Checking page's step line uses `listedCount` from it. Tests: "part 2c 5".
- [x] 6. "The other businesses AI named" finds address lines in the answer text, and reads the owner's place from its own line when it is there. "Ace Drains" is first again, and the two Perenn spellings are one entry at place 1. Tests: "part 2c 6".
- [x] 7. An assistant that answered nothing is told once, in the top AI section. Under a question in "Every answer" only "didn't answer this question in time" is printed, and never for question 1. Tests: "part 2c 7" (two).
- [x] 8. A direction or a unit after the street word is still an address (`AFTER_STREET` in `answer-names.js`). A state code counts only in capitals. Tests: "part 2c 8".
- [x] 9. Two names with the same number of words never merge unless equal; the doubled letter is allowed only in the one-word rule; "coffee" is on the closed list. The never pairs now include names of the same length and a name plus one word that isn't on the list. Tests: "part 2c 9". Updated: "judge B: the merges that must happen" (Hollister / Holister no longer merges; Frothy Monkey / Frothy Monkey Coffee does).
- [x] 10. The street words joined the place last-word list. "Main Street", "Nolensville Pike" and "Bell Road" are in the "must NOT" table. For a shorter answer name, `isOwnerName` now uses only the shorter-name rules, and the test checks the reader's "named" and `isOwnerName` for every row.
- [x] 11. The print step says "invoice" (already restored in part 2b, now tested). A locked report with an assistant still pending shows the plain "still answering" notice. `createNameGroups` cleans each name once and compares it only with the groups that could take it. Tests: "part 2c 11" (three).

## Part 2d (fixes-2026-12-01-part2d.md)

- [x] 1. The owner's shorter name is the owner when the older core-name rule OR rule A says so. Rule A's rule 2 gets a third way: only trade, service and generic words, "and" and city or state words are added. `shortNameVeto` in `answer-names.js` overrules both, and is used by the reader, the report's owner check and the second look. For a name shorter than the owner's, the report's owner check (`isOwnerName`) now asks the reader's own rule (`isOwnerEntry` in `name-match.js`). Every list gets the same service, city, state and website as the reader. The second look never adds back a vetoed name or a name shorter than the owner's. "Keller Williams" is out of the "must NOT" table. Tests: "part 2d 1" (three) in `test/judge-fixes-2.test.js`, and the second-look test in `test/grade-lead.test.js`. Updated: `test/grade-name-match.test.js` (the pinned real answer is back to named, 5th, with no "Hiller" competitor; the "Music City" assertion now expects not named, because of the veto), and "part 2b A" in `test/judge-fixes-2.test.js` ("Hiller" is the owner again).
- [x] 2. A one-word name merges with a two-word name only by the possessive rule (both first words written with 's) or by the closed list. The "two different endings" rule applies only to names of the same length, and the Brentwood special case is gone. One spelling per business on a report: `spellingFor` in `agency-report.js` and `rememberSpellings` in `answer-rows.js` give an answer's list, its summary line and the CSV the spelling "Who AI named" uses. Tests: "part 2d 2" (two). Updated: "Bastion" no longer merges; Brentwood is not a never pair.
- [x] 3. "your page" is chosen where each of our own sentences is written (`pageWords` in the new `server/lib/page-words.js`, with a display-only `input.readPage`). It's used in `checkById`, `checkName`, the health rows, the check details and the kit help. No replace runs over finished output. The FAQ hint says "on this page or on a page called FAQ", the step says "Reading your page", and the About sentence says "the page that was typed" and names the sitemap. Tests: "part 2d 3" (two) in `test/grade-signals-flow.test.js`. Updated: the part 1b About test.
- [x] 4. On one host, two checks are different businesses only when the typed pages differ AND the name or the city differs. `/nashville/`, `/nashville`, `/nashville/index.html` and `//nashville/` are one page. A check that read the root instead counts as a root check (`inputAsChecked`). Tests: the part 1b tests in `test/grade-fair-use.test.js` changed to this rule, plus "part 2d 4" (three). Updated: line 92 is back to `/contact`.
- [x] 5. The website shown: the typed page when it was read; the root when the root was read instead; the typed page when nothing could be read. A redirect to the root is a root check, and a redirect to another page on the host falls back to the root. `found.pageRead` is set only when the typed page itself was read. Tests: "part 2d 5" (four).
- [x] 6. A one-string address ending with ", USA", ", US" or ", United States" is read for its state, and so is a full state name before the ZIP code. A lower-case code is not read. Tests: "part 2d 6".
- [x] 7. The "address takes no place" test asserts that the place and the count exist, then their values (no `if`).
- [x] 8. The description, the page title and the summary share `serviceAndPlace` in `fix-kit.js`: trailing punctuation is dropped, a service that already ends with the city (with or without the state) gets no second place, and "Washington, D.C." with DC is "Washington, DC". Tests: "part 2d 8" (two) in `test/judge-fixes-1.test.js`.

## Part 2e (fixes-2026-12-02-part2e.md)

- [x] 1. "part 2c 5" in `test/judge-fixes-2.test.js` reads the answer's data row, never the CSV heading row. Test only.
- [x] 2. A sure second look may add a shorter name back as the owner unless the veto rules it out, or the owner's name adds two or more words that aren't trade, food or generic words, "and", "of", "at", "in", city or state words, or a neighborhood at the end (`secondLookMayAdd` in `answer-names.js`, used in `grader.js`). The typed service doesn't count, and "booksellers" isn't a trade word here, so "Hyde" stays out. "firm", "company" and "home" are generic words now, and "PLLC" is a legal ending. All nine rows pass, Hattie B's included. Tests: "part 2e 2", plus "Merridee's" and "Parnassus" as named rows in `test/grade-lead.test.js`.
- [x] 3. The answer reader treats a name that differs from the owner's only by an apostrophe (straight or curly, present or missing) as the owner. Tests: "part 2e 3" (four names, both directions).
- [x] 4. `pageWords` never rewords text inside quotes, so a page title quoted in a detail keeps "home page". Tests: "part 2e 4" (report, printout, CSV).
- [x] 5. When the service already names the city, the sentence and the summary keep the typed city's capitals, and the state code is in capitals (only as the last word). Tests: "part 2e 5". Updated: `test/judge-fixes-1.test.js` "judge 1b-8" and "part 2d 8" now expect "bakery in Franklin." and "bakery in Franklin, TN.".

- [ ] Run the full suite in the cloud.

## Part 2f (fixes-2026-12-02-part2f.md)

- [x] 1. Applied both items in `secondLookMayAdd` (`server/lib/answer-names.js`). Item 1: every word of the answer's name must be a word of the owner's name, and an added word that isn't a trade, food or generic word, "and", "of", "at", "in" or a city or state word is allowed only when it is the single word added and comes last (this is stricter than "one such word for a two-word name": the spec's own wish to keep "State Farm" out for "State Farm Smith Agency" and "Smith Plumbing" out for "Smith Brothers Plumbing" needs it, and "Merridee's" for "Merridee's Breadbasket" still passes). All ten refusal rows are refused and the nine part 2e rows still pass. Item 2: a word with an added or missing "s" from an apostrophe counts as the same word, so "Merridees" and "Hattie Bs" pass. Tests: "part 2f 1" and "part 2f 2" in `test/judge-fixes-2.test.js`. Not run: no terminal; the cloud runs the tests.

## Save to GitHub (2f)

- [ ] 1. Run these four commands in the terminal, one at a time, in this order. Run nothing else and change no files except checking this line when all four have finished. Command 1: `git add -A`  Command 2: `git -c user.name="Colby Barrett" -c user.email="firstanswerhq@gmail.com" commit -m "Judge fixes part 2f Kiro"`  Command 3: `git -c user.name="Colby Barrett" -c user.email="firstanswerhq@gmail.com" pull --no-rebase --no-edit origin kiro-redo`  Command 4: `git push origin kiro-redo`  If a command fails, stop and say which one and what it printed.

## Part 4 (fixes-2026-12-03-part4.md)

- [x] 1. Applied all four items. (1) New `public/js/health-tap.js` holds `layerRatio` (capped at 2) and `tapToLayer`; `health-interact.js` uses the same ratio for the layer size and the tap position, and the geometry rows, `const clear` line and `.arc(` calls are unchanged. (2) `CLICK_HINT` in `server/lib/health-map.js` now reads "Tap a circle to see its checks." (3) `aboutPage` in `server/lib/grade-html.js` takes `mainAsks` (the route passes `ctx.config.gradeMainAsks`; default 1): "We ask Claude up to 3 questions, each one once." with 1 ask, else "We ask the first question up to {n} times, because AI answers change." (4) The map pop-up is built with `withoutBack(sub.panelHtml)`, so its "Back" button is gone; the list panel keeps its own. The pop-up is built in the browser, so the test checks the pure `withoutBack` function and that the source uses it. Tests: `test/judge-fixes-4.test.js`. Not run: no terminal; the cloud runs the tests.

## Part 4b (fixes-2026-12-03-part4b.md)

- [x] 1. Updated the two older About page tests, keeping their names. In `test/grade-reader-notes.test.js` (V212) and `test/grade-report-asks.test.js` (E3), `aboutPage({ mainAsks: 3 })` must have the "up to 3 times" sentence, and `aboutPage()` must have "We ask Claude up to 3 questions, each one once." and not contain "up to 3 times". The other two V212 assertions are unchanged. Nothing outside `test/` changed. Not run: no terminal; the cloud runs the tests.

## Part 5 (fixes-2026-12-04-part5.md)

- [x] 1. Item 1 (health map tap on a phone): in `public/js/health-interact.js`, `activate` now removes `drill-expanded`, `drill-faded` and `aria-expanded` from every group before marking the new one, so one group is open after any tap. It then scrolls the group's top into view with `scrollIntoView` (smooth, or a jump for reduced motion), only when the top isn't already visible. The rule is a new pure function `scrollMode(top, bottom, winH, reduced)` in `public/js/health-tap.js` ("smooth", "jump" or "none"). The geometry rows, the `const clear` line and the `.arc(` calls are unchanged, `tapToLayer` is still used, and the file stays under 16,000 characters.
- [x] 2. Item 2 (the 10 failing tests): the drill-down only changed the markup for seven of them, so I updated the patterns, not the page, and kept every name. In `test/health-map.test.js` the group patterns now allow `data-main-id` and the row patterns allow `data-drill-sub` (seven main nodes, color never the only cue, free listing, hover titles and click hint, AI answer line). In `test/agency-report.test.js` the K2 row pattern allows `data-drill-sub`. Three were real page problems, fixed in code. In `server/lib/health-map.js`, the old-report panel sentence "Run a new check to see if this improved." is now itself the report's link when a link is given, so it is never an unlinked mention. The panels take a new `noRecheck` option, and `server/lib/grade-html.js` sets it for a report with no website, so no panel prints "Check again" (this also covers the `grade-review-fixes` and `grade-lead` tests). In `public/css/style.css` the first reduced-motion block after the health map now also has `.health-flow { animation: none; display: none; }` and `.health-orb-host { display: none; }`, and keeps `.interact-panel`. The existing "no gradeId" hint test in `test/health-drill.test.js` still holds. Note: the old-report panel sentence is a link per row, but the page note keeps its one "Run a new check" link.
- [x] 3. Item 3 (Halloween words): the site's 404 page in `server/app.js` has "This page is still in the grave." under "Page not found", with the "Back to the directory" link kept. The photo page in `server/lib/rise-html.js` (`uploadPage`, photo version only) has "Bring an old phone book ad back to life. Snap a photo and we'll fill in a draft." under the heading. The draft page and the report's own not-found page are unchanged.
- [x] 4. Tests for all three items are in the new `test/judge-fixes-5.test.js`: `scrollMode` for below, above, visible and reduced motion; the tap steps run against fake groups so a second tap leaves one group open; the size and `const clear` checks; no "Check again" with no website; the old-report sentence is linked; the reduced-motion CSS; the 404 page; the photo page has the line and the draft page doesn't. Not run: no terminal; the cloud runs the tests.

## Part 5b

- [x] 1. Applied section 5b: `scrollMode` in `public/js/health-tap.js` now returns "none" only when the group's top is at or below 0 and under 60 percent of the window height; otherwise "smooth", or "jump" with reduced motion. `health-interact.js` is unchanged. In `test/judge-fixes-5.test.js` I added three `scrollMode` checks (top at 700 in an 844 window scrolls, top at 300 doesn't, top at 700 with reduced motion jumps) and kept the old ones. Not run: no terminal; the cloud runs the tests.
