# Named competitors and review kit: fourth review (2026-11-30)

Almost everything on the last three lists is done (12,000 fuzzed grades: every sentence is a fixed template; QR read back exactly on 30 cards). Two real defects and a few small ones are left. Add a test for each.

## Named competitors

1. A stored "name" can be answer text, not a business name: "Roto-Rooter (Overpriced", "Rooter-Man (Avoid", "Ace Plumbing, Avoid", "Ace Plumbing Lost Its License", "Hidden Fees", "Rude Staff", "Top pick". A row is shown only when its name passes ALL of these: no unclosed bracket; no comma followed by a capital word; none of the caution words (the same list as the caution rule, after the same clean-up); not one of these labels, case-insensitive: top pick, best overall, runner up, honorable mention, hidden fees, rude staff, pros, cons, note, tip, summary, overview, pricing, reviews; no more than 6 words. A name that fails is left out of this section AND out of the "Who AI named" table above it (put the test in one helper both use), and its answer gives no places. Test each example above, and that "Benjamin Franklin Plumbing" and "Mr. Rooter of Nashville" still pass.
2. Add to the caution word list: terrible, bad review, rip-off, ripoff, do not hire, don't hire, skip these, recommend against, no longer recommend, aren't recommended, not-recommended, caution, overpriced, lost its license. Decode HTML entities (&#39; &amp;) before testing.
3. A numbered list that is interrupted by a line that is not a list item ends there: later numbers give no place.
4. The owner rule applies only to this business's own name: a competitor one or two letters away ("Miller Plumbing" when the owner is "Hiller Plumbing") must still be a row. Treat a name as the owner only when compareNames says "match", or says "close" AND the two names share the same first word or the same last word after removing LLC/Inc/Co. Test Miller/Hiller (row shown) and "Zephyr Plumbng"/"Zephyr Plumbing" (no row).
5. Update tasks.md lines 6 and 8 (the quote tasks) to say the quotes were removed on 2026-11-30 and why.

## Review kit

6. The "Removed." line can be false. After a removal, if a review link read from the owner's website is now used in the messages, say: "Removed your pasted link. The messages below now use the review link from your website." Only when no link at all is left say: "Removed. The messages below no longer have a link." Saving an empty box when nothing was stored changes nothing, shows neither line, and does not count as a save.
7. "Saved." and "Removed." show once only: the redirect carries a one-time marker (for example a short-lived cookie cleared on read, the same way the app shows other one-time notices), not just ?saved=1 or ?removed=1 in the address. Opening the address later shows neither line.
8. The fixed-vector QR test: encode() now picks mask 0 for the fixture link, so the `if (got.mask === 2)` half never runs. Regenerate nothing by hand: add to the fixture test a second comparison that builds the matrix for whichever mask encode() picked (functionMatrix, placeData, applyMask, formatBits) and requires encode()'s modules to equal it, and keep the mask 2 comparison against the fixture rows.
9. Pasted links: also refuse old-style directions links (/maps with a daddr= or saddr= parameter), a bare /maps, and /maps/search/. Decode the path only once and test for "/local/" on the still-encoded path so /local%2F... is refused.
10. Strip U+061C, the soft hyphen and tag characters from the business name in the messages and on the card (use the same helper as named competitors).
