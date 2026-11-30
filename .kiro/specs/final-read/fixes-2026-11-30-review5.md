# Fix list: review 5 (2026-11-30), from the independent re-test of review 4

Review 4 was applied well (105 tests pass, QR codes decode, no quotes, no escaping gaps). These are what the hostile re-test still found. Add or update a test for every item. No scratch files, no web fetches. House wording rules hold.

## Part A: business names (server/lib/competitor-name.js and its callers)

A1. The per-answer line "Other businesses it named:" (server/lib/grade-html.js near line 468, on the report and the print view) does not use the name helper. It still shows answer fragments such as "Roto-Rooter (Overpriced", "Ace Plumbing, Avoid", "Hidden Fees", and keeps U+202E and tag characters. Run every name there through the same isListableName and plainName as the section and the "Who AI named" table. One helper, three places. If no name is left, leave the line out.

A2. Real names are wrongly dropped by the comma rule. Keep a name when the part after the comma is a company ending or a list of trades: "Ace Plumbing, LLC", "Ace Plumbing, Inc.", "Smith, Jones & Associates", "Hiller Plumbing, Heating, Cooling & Electrical". Rule: a ", Word" tail rejects the name only when the tail is ONE word that is a caution word or a label word (Avoid, Skip, Overpriced, Closed, Beware and the like). Any other comma is fine.

A3. Real names are wrongly dropped by caution words inside a name: "Scam-Free Roofing", "Caution Tape Printing Co", "Terrible Herbst", "Steer Clear Driving School". This is about isListableName only (isCautious on answer text stays as it is). Rule: a caution word rejects a NAME only when it is the last word, or is inside brackets, or follows a colon, dash or comma (as in "Ace Plumbing Fraud", "Ace Plumbing (Not Licensed)", "Ace Plumbing: Skip"). A caution word at the start or middle of a name that then ends in ordinary words is kept.

A4. Junk that still gets listed. Reject: a name that is only digits and punctuation ("1."); label phrases, with or without a leading "Our" or "The" and with any Unicode hyphen: "Top Pick", "Runner-up", "Best Value", "Best Overall", "Budget Option", "Budget Pick", "Poor Service", "High Prices", "Key Takeaways", "Honorable Mention", "Editor's Choice"; and names that end in "Permanently Closed", "Closed", "Fraud", "Scam". Normalize U+2010 to U+2015 hyphens to "-" before the check.

A5. isCautious also catches "rip off" (with a space) and "cautioned".

A6. Owner near-misspelling rule must not depend on a fixed list of trade words. New rule, any trade: two names are the same business only if, after lowercasing and removing punctuation, (a) they are equal, or (b) one is the other with a single letter missing, doubled or two neighbors swapped (edit distance 1 by insertion, deletion or transposition; NOT substitution). So owner "Zephyr Plumbing" and "Zephyr Plumbng" are the same (no competitor row, in the section AND in the "Who AI named" table); owner "Hiller Plumbing" and "Hiler Plumbing" are the same; but "Hiller"/"Miller", "Joe's Diner"/"Moe's Diner", "Bob's Tacos"/"Rob's Tacos" are different businesses and each stays a row.

A7. plainName also strips U+180E, U+206A to U+206F and U+FFF9 to U+FFFB. Use plainName for the owner's own name everywhere the report prints it (voice table, orb label, JSON-LD), not only in the review kit.

## Part B: review link (server/lib/review-link.js)

B1. Refuse these, with the usual refused-link message: "https://maps.google.com/?daddr=b" (any maps.google.com link with daddr or saddr), "https://maps.google.com/" (bare host), "https://www.google.com/maps/@36.1,-86.7,15z" (a map position), "https://www.google.com/maps/embed?pb=1", and "https://g.page/" (no path). A g.page link needs a non-empty path. A maps link is accepted only when its path starts with /maps/place/ or it is a writereview link.

B2. The one-time marker cookie: show "Removed." only when a link really was removed in that request, and "Saved." only when one was saved. Simplest: the server keeps nothing new; the cookie value carries an HMAC of the report id and the word, made with the app's existing secret (use whatever secret the app already has for tokens; if there is none, skip this item and say so in tasks.md).
