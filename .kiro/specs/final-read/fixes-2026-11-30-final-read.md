# Final read-through fixes (2026-11-30)

A reviewer rendered the full report for three owners (website + review link; no website; never named) and read it as a contest judge and as an owner. Do the tiers in order. Add or update a test for each item. House rules: American spelling, contractions, "tap" not "press", never "tool", no promises, no Google menu names. Existing tests that quote changed words are updated; no other behavior changes.

## Tier 1: wrong or broken

1. A stray "x" button sits on top of "List your business free" on every report. public/js/health-drill.js sets closeBtn.hidden = true but `.drill-close { display: flex }` in public/css/style.css overrides it. Add `.drill-close[hidden] { display: none; }` and `.health { position: relative; }`.
2. Wrong street address. A site with "Call (850) 555-0134" followed by "1420 Thomasville Road" gives "0134 1420 Thomasville Road" in the FAQ, the hidden FAQ code, the business label streetAddress and the listing preview. STREET_PATTERN in server/lib/page-facts.js lets the house number be followed by more words, so the phone's last four digits are taken as the number. A match must not start inside or right after a phone number; when two numbers sit before the street word, use the one nearest the street name. Test with that exact text.
3. Ungrammatical sentence when the owner typed no description: "Marisol's Home Cleaning offers house cleaners. Serving Tallahassee, FL." (server/lib/fix-kit.js, Google description and FAQ). When the service is a category name for people (ends in "ers", or equals the listing category), write "{name}: {service} serving {city}, {state}." for the Google description and "{name} is one of the {service} serving {city}, {state}." for the FAQ answer.
4. Fix pack for an owner with no website: intro says "We wrote it only from what you typed." (no "found on your website"); FAQ box is headed "FAQ for when you have a website" with help "Keep these for whoever builds your website."; drop "because it uses your own words" when the owner's words were left out; the combined box is titled "Both pieces together" when it holds two; the line "We left out the hidden FAQ code..." sits OUTSIDE the copy box and is not in fix-pack.txt.
5. "Reviews shown on your website: Shown" when the site only links to reviews (server/lib/grade-checks.js near line 301). When only a link was found the card says: "Your home page links to your reviews. AI reads reviews best when a few are written on the page itself."
6. The combined fix pack box: its copy text must not carry owner instructions. Use the download's note ("This is code for your website. Give it to whoever looks after your website, to add to the same page as the questions and answers above. Visitors won't see it."). Show this box collapsed by default (a details element, open on the print page).
7. Pending watch page contradicts itself: after "Until you do, we won't email you." say "Alerts will go to {masked email} once you confirm."
8. Watch page: "Your first check will appear here by {date}" above a table that already has a row becomes "Your next check will show here by {date}."
9. The owner's phone number, email or web address must never go into the question sent to the AI. If the owner's "about" words hold one (use the same test as the Google description), ask the plain question "Who are the best {service} in {city}, {state}?" instead. Test: about "I clean houses. Call me at 850-555-0177" asks the plain question, and the report, watch page and emails never show the number.

## Tier 2: one name for one thing

10. "Your fix kit" and "Your fix pack" are two sections in a row. Rename the fix pack heading to "Words to paste: Google profile and FAQ"; the download link "Download these as a text file to email to your web person"; "at the end of this report" becomes "further down this page".
11. The watch: use "monthly watch" everywhere an owner reads (this replaces the earlier "monthly check" choice). "A monthly watch is already on for this report." / "It's the only way back to your monthly watch." / confirm email "asked for a free monthly watch". Report heading "Monthly watch", button "Start the monthly watch".
12. The product name: "AI Visibility Check" everywhere, never "AI Grader" ("Back to the AI Visibility Check", "Sent by the AI Visibility Check from First Answer Pages"). Update NOTIFY wording in the README too.
13. "Two competitors were named in every answer." becomes "Two other businesses were named in every answer."
14. WATCH_PROMISE: "We'll tell you if {assistant} starts or stops naming your business." (the assistant label; "naming", not "recommending").
15. One caveat wording on watch pages and emails: "{assistant} can answer differently each time you ask, so treat this as a snapshot, not a ranking."
16. Service area: never "and nearby areas" anywhere (fix kit summary and the "With the fixes" preview too). "Serving {city}, {state}."

## Tier 3: house rules

17. "tool": "so search and AI tools can find them all" becomes "so search engines and AI assistants can find them all"; "so every tool can read them" becomes "so search engines and AI assistants can read them".
18. "press": "Tap Confirm in it to start the email alerts." / "Tap Confirm to start the email alerts." / email "open this page and tap Confirm" / BAD_CONFIRM_TEXT "...and tap Confirm again."
19. Contractions on every owner-facing page and email: didn't, won't, we'll, wasn't, couldn't, it's, that's, there's, doesn't, aren't. Known spots: "Claude did not name your business" (watch headline, table, notNamedText, change email), "we will not email you", "We will tell you", "If this was not you", "We could not find that watch", "It is the only way back", "Contact us and we will take a look", "It is the text Google shows under your title", "That is 51 out of 100", "there is nothing to check again", and the about page ("It does not log in", "Reports are not listed", "It is private to them"). Add one test that renders the report, the watch pages, the emails, the card page and the about page and fails on \b(did|do|does|will|was|is|are|could|can) not\b outside quoted AI answers and code boxes.

## Tier 4: the owner knows what to do, and a judge gets it in 30 seconds

20. One sentence under the business name at the top of the report: 'We asked {assistant} "{the first question}" and checked your website for what AI reads.'
21. An "On this page" strip under the score with jump links: Who AI named, Words to paste, Ask for reviews, Monthly watch (each only when that section is on the page). On phones the health list starts collapsed with "Show all {n} checks".
22. The watch offer must not be the last thing on the page: move it up to just after "Who AI named" / "The other businesses AI named". Inside it, the two sentences come first, then the email box, then the button.
23. Section order: "Want help?" moves after "Ask for reviews".
24. Change email adds: "That can happen with no change on your side. Your watch page shows every month so far." The watch page gets one line linking back to the report: "See what to fix on your report."
25. Health fixes point at the new sections: the "answers common questions" fix adds "There's one ready to paste further down this page."; the reviews fix adds "Messages to ask for reviews are further down this page."
26. Review kit when a link was found on the site: the box is labeled "Use a different link (optional)" and the save help under it is not shown; when no link: "Copy the review link Google gives you in your Business Profile, paste it in the box below and tap Save the link." once, then only "To remove it, clear the box and tap Save the link."
27. Review card page: add a "Print this card" button (a link styled as a button that calls window.print from public/js, with the keyboard text kept as the fallback; hidden when printing).
28. Named competitors when the owner was named in none or in all of the answers: drop the "left you out" line (it is the same on every row).
29. Under the "Who AI named" table add: "Your score counts only the first question, asked {n} times: {x} of {n}." so "2 of 4" and "1 of 2" don't look like a contradiction.
30. Watch page with no email: "You didn't add an email, so changes show on this page only." (once). With email: "Bookmark this page. The link is in every email we send too."
31. "Prepared by" on an owner's report: "Printing for a client? Add your company name here and it shows on the printout." Remove "Use the print page for clients; the web page above is for you."
32. Card tips: "What they write is up to them." appears once, not in two tips in a row.
33. FAQ pairs: "Where do you work?" becomes "What area do you serve?"; drop "Where can I find you online?" from the website FAQ (keep it out of the hidden code too).
34. Hidden FAQ code first sentence: "This is a short block of code (called FAQ schema) that visitors never see."
35. Small ones: "The map also shows" becomes "The health map below also shows"; "about the business" becomes "about your business"; "We used what you do instead." becomes "We used the service you picked instead."; fix examples use the owner's own service and city, never "plumber" or "Nashville"; "We sent a message to" becomes "We sent an email to"; the longer text message ends with the link (nothing after it); under the Google description add "It's short on purpose. Google allows up to 750 characters, so add a sentence of your own if you like."; times on the report show no time zone letters (date only).

## Tier 5: layout

36. Style the three text inputs ("Email for alerts", "Your Google review link", "Prepared by") like the form on /grade: full width on phones, at least 44px tall, padding, the same border and font. No new colors.
37. Watch table on a phone: short dates ("Dec 31, 2026") so they never break mid-word.
