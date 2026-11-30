# Named competitors: code review findings (2026-11-29)

The rule behind all of these: we must never show, in quotation marks, words the AI did not write, and never say anything about another business that the stored answer does not support. When unsure, show no quote and no place. Apply to server/lib/named-competitors.js and named-competitors-html.js. Add a test for each item. Do the wording list (fixes-2026-11-29-reader.md) in the same pass.

1. Quotes are being altered. URL_LIKE removes any word.word (a missing space after a period deletes real words) and PHONE_LIKE removes years and review counts ("In business 1990-2015" loses the years; "Rated 4.8 (12000 reviews)" loses the numbers). Tighten both: a web address needs http(s)://, www. or a known ending such as .com .net .org .io .co .us .biz .info; a phone number needs a real phone shape (10 or 11 digits with optional +1, grouped 3-3-4). If anything is removed from the middle of a quote, do not show that quote at all.
2. A quote cut at the length limit ends with "..." (also in the wording list).
3. Finding the line about a business. Also read: a description on the next line or the next indented bullet under the name; a linked name `[Ace Plumbing](https://...) - text` (skip the link, use the text after it); a short bracket before a dash `Ace Plumbing (Downtown) - text` (try the next separator on the same line before giving up); an unspaced em dash `Ace Plumbing—text`. When nothing is found, the line is "The AI named this business but didn't say anything about it." only if the name's line really has no other words; otherwise show no line.
4. A business the AI warned against must not look like a pick. If the name sits under a heading or lead-in that warns ("avoid", "not recommend", "stay away", "complaints", "be careful", "warning"), show it with the count only: no place, no quote, and the line "The AI mentioned this business but did not recommend it." Never use the word "picked".
5. Places must come from the stored list (the names after the name checker's drops, the same list that gives the owner's "2 of 3"), not from the raw answer text. A dropped first line must not push everyone down a place.
6. Only claim a place for answers that numbered their list (1. 2. 3.). A sentence or a plain bullet list gives no place. Do not keep counting into a second list in the same answer.
7. The "What you can do" sentence counts only failed checks about the owner's own website. Do not count ai-named or google-profile. Test: a grade whose only failed check is ai-named shows the zero-checks sentence.
8. The owner must never be listed as its own competitor. Use the `own` flag from listedNames and the same name matching the grader uses (so "Zephyr Plumbing" and "Zephyr Plumbing LLC" are the owner). Merge rows that differ only by LLC, Inc, Co, a trailing 's or punctuation, so one business cannot fill several of the 5 rows.
9. Speed: stop scanning a line once the prefix is longer than the name, cap each line at 400 characters for this search, and build quotes only for the 5 rows that are shown. Test: a 4,000-character line of colons finishes in under 50 ms.
10. Strip control and direction-changing characters from names and cap a name at 80 characters before showing it.
11. Add simple styles for .grade-reasons and .grade-reasons-quote that match the report (no new colors).
12. README: say "the other businesses AI named", not "named instead".

Monthly watch, same pass:
13. The offer on the report (watch-html.js offerText) still says "We email you only if the answer changes" before the owner has typed an email. Use wording that is true either way: "If the answer changes, it shows on your watch page. Add an email and we'll send it there too. We use the address for nothing else."
14. hasEmail must be true only when the masked email is not empty, so the page never prints "Alerts go to ."
