# Named competitors (add-on 3, from the Nov 26, 2026 competitor research, rank 3)

Owner: Colby. After a weak result the owner's first question is "who did AI name instead of me, and why?" The report already lists names and counts ("Who AI named"). This add-on adds, for each business AI named, a plain reason it may have been picked, using only what the stored answers say.
Rules that still apply: `.kiro/steering/wording.md`, `grader-safety.md`, `rebuild.md`. Plain words. American spelling. No dollar figures. Never promise or imply that anything makes an AI assistant name a business. Say "days to weeks". Do not use the word "guarantee".
Do not touch the ChatGPT, Gemini, Grok and Perplexity second opinions. Do not touch the progress bar, polling or reload code, or `public/js/grade.js`. `public/js/health-interact.js` stays under 16,000 bytes.

## Why
HubSpot's grader and Local Falcon show share of voice. Ours shows the same counts but never says why a name came up. We have no data about a competitor's website or profiles (we only check the owner's), so the only honest reasons are in the answers themselves: how often and how high they were named, and what the AI wrote about them.

## Requirements
1. In the full report, the existing "Who AI named" section gets, under its table, a list "What AI said about the businesses it named" (we never say why AI named a business). Directly under the heading, always: "This is what the AI assistants said when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change." It lists up to 5 businesses that AI named and the owner is not (the most-named first, ties by first position). Not shown when no answer named another business.
2. Each business shows only these facts, each from stored answers: how many answers named it ("Named in 2 of 4 answers", "Named in both answers", "Named in all 3 answers", "Named in the 1 answer we got"); its place in the answers that numbered their list ("Listed first in 2 answers.", "Listed second or third in 1 answer."), only when positions exist; whether it was named in answers that did not name the owner ("It was named in 2 of the 3 answers that left you out.", left out when that count is 0); and, when an answer's own line about it can be quoted unchanged, that line in quotes, marked as the AI's words.
3. The AI's words: the text after the business's name on the line where the answer lists it (or on the next line or indented bullet), with list marks and bold marks removed, at most 160 code points, cut at a word boundary and ending with "..." when cut. A quote with a web address, email or phone number anywhere but its very end is not shown at all. Shown as: `Claude wrote: "..."` with the assistant's label from `providerLabel`. At most one quote per business (the main assistant's first answer that has one). When the name's line is the name alone, the row says "The AI named this business but didn't say anything about it."; when it has other words that cannot be quoted safely, no line is shown. Nothing is made up.
4. Every quote is followed once, for the whole list, by this line: "The lines in quotes are the AI's own words, not ours. We didn't check whether they're true, and AI can get things wrong." No reason is ever written by us beyond the counts and places in requirement 2. We do not say why the AI named a business, only what it wrote.
5. A tie-in to the owner's own results is allowed only as one fixed sentence under the list, built from checks that really failed, and only when at least one check failed: "On your own site, {n} {check or checks} still need work. They are listed below." No claim that any check explains a name. When no check failed, no sentence.
6. Only answers from `answersOf(grade)` count (the same set as "Who AI named", second opinions included), so the counts equal the table above. A business is matched to a name the same way `shareOfVoice` matches (normalized text), never by a new rule.
7. No new AI call, no new fetch, no new stored field, no change to the score, the answers, or `competitors` on any answer. Nothing is stored; the list is built when the page is drawn.
8. Safety: every name and every quote is untrusted text. Strip control characters, escape on every page, never make a link of it, never follow it. A quote that holds text like "ignore the question" is shown as plain quoted text and has no effect.
9. The agency report (`prepared-by`) and the print page show the list too (they already show "Who AI named"), without the owner-facing sentence in requirement 5.
10. The spreadsheet download (`data.csv`) is not changed.
11. Tests as listed in design.md. The existing suite must still pass except the lines named there.

## Rules that still apply (checks, not new work)
The locked (not yet unlocked) report shows nothing new: the free part keeps its current competitor lists.

## Not in this change
No data about competitors from any outside site, no Google or Bing lookups for them, no scores or grades for competitors, no "how to beat them" advice, no dollar or lost-sales figures, no change to `shareOfVoice`, `analyzeAnswer`, the name checker, the score, the second opinions, the progress bar or `public/js/grade.js`.
