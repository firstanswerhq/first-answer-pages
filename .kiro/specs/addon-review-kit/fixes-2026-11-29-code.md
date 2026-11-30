# Review kit: code review findings (2026-11-29)

The QR encoder was checked against three independent decoders (284 codes, all read back exactly) and is correct. Do not change server/lib/qr.js except item 9. Do these in the same pass as the wording list (fixes-2026-11-29-reader.md). Add a test for each item.

1. A link read from the owner's website is only used as the review link when it is review-shaped: g.page, maps.app.goo.gl, a /maps/place/ link, a link with writereview or lrd= in it, or search.google.com/local/ (with the slash). A "Get directions" link (/maps/dir/) or any other Maps link is NOT a review link: treat it as "no link found". Always show where the link came from ("We found this review link on your website...", see the wording list), and offer the card only for a pasted link or a review-shaped one.
2. A link too long for a code (over 213 bytes): the section must not promise a QR code, and the card says so (wording list item 5). Remove the silent catch.
3. Store, show and encode the same string: the parsed address (url.href), never the raw pasted text. Refuse a pasted link whose raw text has a backslash, any non-ASCII character, any control or direction-changing character, or an @ before the path. Refuse Google redirect paths on every allowed host, whatever the letter case or encoding: /url, //url, /%75rl, /local_url, /maps/url, and /search with btnI. The link in the four messages, on the card and in the QR must be the same string, character for character.
4. A repeated reviewLink field (an array) is refused with the 422 page. It must never delete the stored link.
5. Refused links count toward the rate limit, the same as accepted ones.
6. Text message: count the length without the [CUSTOMER NAME] placeholder (wording list item 9).
7. Tests to add: a /maps/dir/ link on the site gives "no link found"; a 300-character Google link shows the too-long message and no code; the backslash, full-width letter, empty-userinfo and redirect-path links are refused; a 413 body and a CRLF id on the two new routes; a hostile business name in the card title; a POST with the lead gate off and no cookie (pin the intended behavior).
8. Add one fixed-vector test for the QR: the matrix for "https://g.page/r/abc/review" at level M must equal a matrix stored in the test file (so the check does not depend on the decoder written beside the encoder).
9. qr.js penalty rule 3 should treat the quiet zone as light (matches the reference). Scanning is not affected; do this only if the fixed-vector test still passes.
10. Finish task 11 in tasks.md (README final step, the full-suite note). Leave the two-phone scan reminder for Colby.
