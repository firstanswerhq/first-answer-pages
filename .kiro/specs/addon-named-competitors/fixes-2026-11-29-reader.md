# Named competitors: wording fixes from the plain-English reader pass (2026-11-29)

Apply to server/lib/named-competitors-html.js (and the strings it takes from named-competitors.js). Update requirements.md where it quotes the old words, and the tests. American spelling, contractions, never "tool", no promise that fixing checks gets a business named. House test V207 (test/grade-reader-notes.test.js) must pass again without changing that test.

1. Add one line, always shown, directly under the heading: "This is what the AI assistants said when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change."
2. Heading: change "Why AI may have picked them" to "What AI said about the businesses it named" (we never say why). Update requirement 1.
3. Count line. count equals total and total is 2: "Named in both answers." count equals total and total is 3 or more: "Named in all 3 answers." total is 1: "Named in the 1 answer we got." Otherwise keep "Named in 2 of 4 answers."
4. The "didn't name you" line. missedCount 0: leave the line out. missed 1: "It was named in the 1 answer that left you out." All of 2: "It was named in both answers that left you out." All of 3 or more: "It was named in all 3 answers that left you out." Otherwise: "It was named in 2 of the 3 answers that left you out."
5. Next-step line: "What you can do: 1 check on your own website needs work. It's in the list further down this page." / "What you can do: {n} checks on your own website need work. They're in the list further down this page." With zero failed checks: "Nothing here needs fixing today. AI answers change over days to weeks, so check again later."
6. Own-words line: "The lines in quotes are the AI's own words, not ours. We didn't check whether they're true, and AI can get things wrong." Update requirement 4.
7. "The answer gave no reason." becomes "The AI named this business but didn't say anything about it."
8. Position lines: "Listed first in 2 answers." and "Listed second or third in 1 answer." Use "both answers" / "all 3 answers" when it covers every answer.
9. A quote cut at 160 characters ends with "..." before the closing quote mark (cutAtWord returns whether it cut).

Add or update a test for each item.
