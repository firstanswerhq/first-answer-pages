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

## Part C: rendered pages (checked at 390px and 1280px in a real browser)

All 37 final-read items were checked on rendered pages. 35 are right. These are what is left.

C1. Final read item 21, phone width. "Show all 47 checks" renders as a default gray browser button about 21px tall, and the list above it is NOT collapsed (about 24 rows are open; with no website they all read "Not checked / No website given."). Make it a styled button like the other buttons on the report, at least 44px tall, and make the list really collapsed on phones until it is tapped. With no website, collapse it to the group headings only.

C2. Contractions (final read item 19) missed in two places: the /grade bad-stamp message "That did not go through. Please check your details and send the form again." becomes "That didn't go through. ..."; the locked report's "Why the phone number? It is the fastest way to help..." becomes "It's the fastest way...". Search all server files once more for " did not ", " It is ", " do not ", " cannot ", " is not ", " are not ", " was not ", " will not " in text an owner reads, and fix each.

C3. No-website report intro has a stray period: `We asked Claude "Who are the best house cleaners in Tallahassee, FL? Name your top 5.".` When the quoted question ends in ".", "?" or "!", add no period after the closing quote.

C4. Banned word. A health fix says "so people and AI tools can find the exact thing you do." Change to "so people and AI assistants can find the exact thing you do." Then search every string an owner can read (server/, public/, emails, the .txt and .csv downloads) for the word "tool" and remove each one. Add a test that renders the report, print view, watch pages, emails and fix pack text and asserts none contains "tool" as a word.

C5. No-website report, "Ask for reviews": it says "We couldn't find your Google review link on your website..." to an owner with no website. With no website say: "Paste your Google review link here and we'll make your card and messages."

C6. No-website report where the business was named in none of the answers: "Nothing here needs fixing today. AI answers change over days to weeks, so check again later." That is wrong when AI didn't name the business. Show the "nothing needs fixing" sentence only when the business WAS named in every answer and no check failed. Otherwise leave it out.

C7. Counts in sentences follow the house rule: "You were named in 4 of 4." becomes "You were named in all 4."; with 2 it is "You were named in both."; "asked 2 times: 2 of 2." becomes "asked 2 times: both." Partial counts stay ("2 of 4"). Table cells keep their numbers.

C8. The search summary repeats the place: "Marisol's Home Cleaning: house cleaners in Tallahassee, FL. Call (850) 555-0134 today. Serving Tallahassee, FL." When the summary already names the city, don't add "Serving {city}, {state}." Add it only when the owner typed a service area that is different from the city.

C9. Print view:
 - the combined "all pieces together" box prints with no heading and repeats everything: leave that box out of print;
 - the health map picture prints about 115px wide and can't be read: in print make it the full width of the page, or leave the picture out and print only the list;
 - an empty "Customer basics" subheading prints: never print a subheading with nothing under it;
 - paper still says "Tap Copy, or select the text and copy it.": hide that line in print.

C10. Desktop width: the health list runs about 2,500px beside a short map, leaving the left column empty below the map. Make the map column sticky (position: sticky; top: 16px) so it stays in view while the list scrolls, or put the list under the map at full width. Choose the simpler one.

C11. No-website fix-pack.txt heads the FAQ "FAQ for your website"; the page says "FAQ for when you have a website". Use the page's heading in the text file too (one constant).

When done add a section for review 5 to .kiro/specs/final-read/tasks.md.
