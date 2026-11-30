# Fix list: must-fix before ship (2026-11-30), from the final verification of review 5

Every review 5 item landed (A1 to A7, B1, B2, C1, C3 to C11; C2 partly). The verifier rendered every page at 390px and 1280px and found seven things that must be fixed before the merge. This is the LAST fix list. Fix exactly these, add or update a test for each, change nothing else. No scratch files, no web fetches.

1. BROKEN (regression from review 5 C1), phone width. The health map says "Tap a circle to see its checks", but tapping a circle shows 0 rows. In public/css/style.css (near line 3306) `.health-collapsed .health-group > :not(h3) { display: none }` beats `.drill-expanded`. A tapped circle must show that group's rows: exempt `.drill-expanded` from the collapse rule (or remove `health-collapsed` from the list when a circle is tapped). After the fix: collapsed by default, a circle tap opens that group, "Show all N checks" opens everything.

2. BROKEN, both widths. The first tap on any circle throws "The radius provided is negative" in public/js/health-interact.js near line 283 (`sr - 1` passed to arc). Clamp every radius passed to arc with `Math.max(0, ...)`.

3. BROKEN, both widths. After tapping a circle its label overlaps itself: the ring of small dots sits over the word (for example "Website"), and a small "Website Partly" label is drawn over the big "Partly". When a circle is open, draw its name and state ONCE, and keep the small dots clear of the text (move the ring outward or the label below the circle). Check the drill-down for every circle.

4. FALSE. server/lib/grade-html.js near line 368 counts the unfiltered names: a report said "It named these 5 businesses, not yours." above 4 names. Count the names that are actually listed, after the name helper has filtered them. With one name: "It named this business, not yours."

5. FALSE. Owner "Zephyr Plumbing", answer says "Zephyr Plumbng": the per-answer line "Other businesses it named:" lists "Zephyr Plumbng" as another business, while the table treats it as the owner. Drop names that isOwnerName says are the owner from that line too (same rule as review 5 A6).

6. RULE. server/lib/grade-html.js near line 1496: "It is ${score} now." becomes "It's ${score} now."

7. FALSE (edge). reviewLinkHref("https://www.google.com/maps/place/") is accepted with no place. A /maps/place/ link needs a non-empty place name after it; otherwise refuse it with the usual message.

Add a section for this list to .kiro/specs/final-read/tasks.md.
