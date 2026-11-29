# Fix pack: house wording rule (2026-11-29)

The test "V216: a report page uses didn't in plain sentences and not did not" (test/grade-reader-notes.test.js) now fails because the fix pack text says "did not". The house rule (.kiro/steering/wording.md) is contractions in plain sentences.

1. In every owner-facing fix pack sentence (server/lib/fix-kit.js and the fix pack part of server/lib/grade-html.js), change "did not" to "didn't", "could not" to "couldn't", "do not" to "don't", "does not" to "doesn't" and "will not" to "won't". This includes FAQ_ADD_FIRST, GBP_ABOUT_LEFT_OUT and the built left-out sentence, FAQ_JSON_TEXT_NOTE, the section intro ("We didn't add anything else.") and PACK_HELP.all ("Don't paste this whole box into Google.").
2. Update the fix pack tests that quote the old words.
3. V216 must pass again without changing that test.
