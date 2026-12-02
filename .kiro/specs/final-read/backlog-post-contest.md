# Post-contest backlog (not for the contest build)

From the final verification on 2026-11-30. None of these block shipping.

- The owner's name in the page title, the h1 and one h3 keeps hidden characters (soft hyphen, U+061C, U+180E, tag characters). Use plainName there too.
- "asked once: 1 of 1." when GRADE_MAIN_ASKS=1. Should read "asked once: named." or similar.
- There is no way to collapse the list again after "Show all N checks".
- Contractions still missing in: health-signals.js near line 103 ("you are closed", "If that is wrong"), seance-html.js near line 130 ("did not name"), verify.js and rise-html.js.
- The one-time Saved/Removed marker, and review-card emails beyond the confirm email, the CSV download and the review card were not re-read in the last pass.
- Two of the 10 older failing tests fail because 47 hidden "Check again" forms are in the no-website report's HTML. Never visible, but worth removing.
- Named competitors: quotes about other businesses as their own spec.
- WhatsApp link on listings as an optional add-on.

## From the live judge test and its review (2026-11-30, evening)

- Two locations of one franchise block each other under the 7-day rule (mrrooter.com/nashville/ then mrrooter.com/memphis/). A different typed page and city should be a different business.
- Address reading: running text such as "12 Main St, Nashville, or call" drops the address because "or" and "in" read as states. Safe (the owner sees "Add your street address") but worth fixing.
- City spellings and suburbs: "St. Louis" vs "Saint Louis", or a label in Antioch for a business typed as Nashville, drop the owner's own address from the listing preview.
- Four posts at the same instant for one business from four addresses can each start a check (same as before). The rate limits and the daily cap bound it.
- A name ending in punctuation gives "Yum!: plumbers in Nashville, TN."
- "Who AI named": near-duplicate names stay separate rows ("Merridee's Breadbasket" / "Meridee's Breadbasket", "Perenn" / "Perenn Bakery").
- Phone health map: when a circle is open, its ring of small dots sits toward the middle and brushes the neighboring circles.

## From the Dec 1 review of judge-fixes part 2 (owner decision needed)

- A parent brand or host institution named by an answer still counts as the owner: "Vanderbilt University" for "Vanderbilt University Bookstore", "Nissan Stadium" for "Nissan Stadium Parking", "Walmart Supercenter" for "Walmart Supercenter Pharmacy", "Wells Fargo" for "Wells Fargo Advisors". A rule strict enough to stop these would also stop real cases such as "Hyde Brothers" for "Hyde Brothers Booksellers", so it needs a decision.
- Neighborhoods and nearby towns with no place-word ending still count: "Belle Meade" for "Belle Meade Dental", "Mount Juliet" for "Mount Juliet Plumbing". A list of place names per city would fix it.

## From the Dec 2 review of judge-fixes parts 2c and 2d

- "The other businesses AI named" loses its places when the owner is written shorter and the same list also has a street address or the owner's full name.
- The possessive merge is wide: "Lowe's" with "Lowe's Plumbing", "Sam's" with "Sam's Club". The closed-list merge also joins "Green Hills" with "Green Hills Grill" and "Midtown" with "Midtown Cafe".
- The 7-day rule can be dodged by changing the page and one letter of the name.
- FAQ hint with a typed page says "on this page", which can read as the report.
- "Washington D.C." with DC, and "Franklin, Tennessee" with TN, repeat the state.
- Addresses kept as businesses: "1000 Broadway", "501 Broadway Nashville", "99 Seaboard Ln", "1 Titans Way", "2 Victory Ave", "12 Public Square".
- A one-string address in the same state but another city is still offered to the owner.
- "Edley's" and "Edley's Bar-B-Que" stay two rows.

## From the Dec 2 review of judge-fixes part 2e

- The apostrophe rule covers names in a list or in bold, not a name in a plain sentence ("I'd suggest Joes Pizza.").
- The description sentence capitalizes only the typed city ("plumbers in nashville and Franklin."); words the owner typed with a capital should keep it. A service that names a different city gives two cities.
- The suggested page title still shows a lower-case city when the service names it.
- A city word is capitalized wherever it appears in the service ("Mobile detailing in Mobile").
- A page title that contains one straight double quote is still reworded by the "your page" wording.
