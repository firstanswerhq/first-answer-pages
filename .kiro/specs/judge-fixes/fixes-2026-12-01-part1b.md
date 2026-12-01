# Judge-test fixes, part 1b (2026-12-01)

Kiro writes this code and its tests. This list comes from the cloud test run and an independent review of commit `0eeefc7` (part 1). Do it after part 2 is finished, or before it if you have not started part 2 yet. Same rules as part 1 and part 2 (American spelling, never the word "tool", contractions, "tap", no em dashes, no promise of results; every item gets tests; never delete a test; tests make no network calls; no scratch files; no web fetches). When done, add a "Part 1b" section to `.kiro/specs/judge-fixes/tasks.md` with one checked line per item.

Cloud run on part 1: 2,406 tests, 2,393 pass. Thirteen fail: the 10 known older ones, and the 3 in item 1 below. Everything else in part 1 was checked and is right, including the host safety of item 3 (about 45 hostile addresses; the host that is fetched never changed) and `safe-fetch.js` being untouched.

## 1. Three new tests fail, and the "not shown" checks in the same file can never fail (must fix)

File `test/judge-fixes-1.test.js`, the item 2 tests ("missed only", "one of each", "missed question 1 while its other questions are pending").

The exact error, three times:

```
The expression evaluated to a falsy value:
  assert.ok(html.includes(MISSED('ChatGPT')))
```

Cause: the helper `MISSED` escapes the whole sentence, so it looks for `didn&#39;t answer in time.`. The page escapes only the assistant's name and prints a plain apostrophe: `ChatGPT didn't answer in time.` The page is right. The test is wrong.

Because of the same mistake, every check of the form "the page does NOT include MISSED(...)" passes no matter what the page says, including the whole "pending only" test.

Fix: the tests look for the sentence exactly as the page prints it. After the fix, break the code on purpose in your head: if an assistant were shown both ways again, at least one of these tests must fail.

## 2. Two location pages on one website are two businesses for "checked recently" too

With the 7 day rule on, a check for `https://zephyr.example/nashville/` blocks a check for "Zephyr Plumbing of Memphis", Memphis, `https://zephyr.example/memphis/`. The Memphis owner is told "Someone already ran this check, so the report is private to them." This is the franchise case item 3 was written for. The `/a/` against `/b/` rule from part 1 is only reached when the fair use rule is off, because the "same business" test for the 7 day rule runs first.

Rule: for the 7 day rule, two different typed pages on one own-domain host are different businesses. The same typed page twice still blocks. A check with the root and a check with a page on that host are different too. Nothing changes for businesses with no website or for the name, city and phone parts of the rule.

Tests: Nashville page then Memphis page: not blocked. Same page twice: blocked. Root then `/nashville/`: not blocked.

## 3. A typed page that redirects to another host must not move the host-level checks

If `/nashville/` loads with a final address on a different host, robots.txt, llms.txt and the sitemap are now read from that other host, and the typed host's own files are never read.

Rule: a typed page whose final address is on a different host than the typed host counts as "didn't load": fall back to the host root and behave as today. Host-level checks always start from the typed host's root. (A redirect between `www.` and the bare name of the same site is the same host for this rule, exactly as the root is treated today.)

Tests: typed page redirecting to `other-host.example`: no call is made to `other-host.example/robots.txt` or `/llms.txt`; the root of the typed host is read.

## 4. When the typed page didn't load, show the address that was read

An owner types `zephyr.example/nashvile-typo/` (404). The check reads the root, which is right. But the preview "Website:" line, the business label `"url"`, the claim form prefill and the CSV all carry the dead address.

Rule: when the fallback to the root was used, the stored and displayed website is the root that was read. When the typed page loaded, it is the typed page, as in part 1. The CSV prints the address that was read, never a posted page value that was ignored (for example an `http:` page beside an `https:` website).

Tests: 404 typed page: report, business label, claim prefill and CSV show the root. Loaded typed page: they show the typed page.

## 5. Address from another city or state: three gaps

- A business label whose address is one string ("100 Peachtree Street, Atlanta, GA 30303") is kept and offered to a Franklin, TN owner with its phone. Rule: a string address that names a different state than the one typed (two-letter state before a ZIP code, or at the end) is treated like the object form.
- With several business labels on a page (a bakery with three locations), only the first is looked at. Rule: prefer the label whose city and state match what the owner typed; only if none matches, use the first rule above on each.
- Hours from a label that was ruled out as "elsewhere" still go into the fix kit as the owner's hours. Rule: nothing from a ruled-out label is offered: not address, phone or hours.
- City matching is too strict. Treat as the same city: "Saint" and "St." ("Saint Louis", "St. Louis"); a label city that contains the typed city followed by a comma and state ("Franklin, TN" for typed "Franklin"). Do not go further than that.

Tests: one case each; the three-location page with the Franklin label second gives the Franklin address and phone; scores do not change.

## 6. The report says "home page" when it read the page the owner typed

A franchise owner who typed their Nashville page is told "Not on your home page", "Use this as your home page title.", "Paste this business label ... into your home page", "Hours on the home page", "We found no street address on your home page". They would go and ask to change the national home page.

Rule: when a typed page (not the root) was read, these sentences say "your page" (labels: "on your page"). When the root was read they stay as they are. The About page sentence "It reads the home page, /robots.txt and /llms.txt. Each is read at most once per check." becomes true for both cases: it reads the page you typed (your home page if you typed none), plus /robots.txt and /llms.txt, and if the page you typed doesn't load it reads your home page instead.

Tests: with a typed page, none of the report, the print page, the fix pack or the CSV contains "home page"; with the root, the wording is unchanged from today.

## 7. The "escaped wherever printed" test for item 3 doesn't test it

`test/grade-signals-flow.test.js`, the escaping test near the end of the item 3 block. The fix pack check (`includes('<') === false`) can't fail. The print page check only looks for the raw form being absent. The CSV check only looks for the raw address being present.

Fix the test, not the code (the code is right): use a typed path with an apostrophe and an ampersand (`/o'neil&co/`); assert the escaped form IS on the report, in the business label and on the print page, and the raw form is not; assert the CSV cell is quoted correctly when the address has a comma in it.

## 8. Small ones

- Description sentence (part 1 item 8): a service that ends with a period gives "...: bakery. in Franklin, TN."; a service that already names the city gives "...: bakery in franklin in Franklin, TN."; a city typed as "Franklin, TN" gives "in Franklin, TN, TN.". Strip a trailing period from the service, don't add "in {City}" when the service already ends with the city, and don't repeat the state.
- The 300 character limit on a typed path counts the percent-encoded form, so 60 accented letters fall back to the root. Count the decoded characters.
- A relative link on a typed page (`drain-cleaning` on `/nashville/`) is resolved against the root. Resolve it against the page that was read.

Tests: one case each.
