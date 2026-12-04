# Part 3 behavior reference (2026-12-01)

What the parts named in `fixes-2026-12-01-part3.md` do today, in behavior words only. Sentences in quotation marks are the exact words a user sees. Names of exports, ids, classes, attributes, routes and test files are given because other code depends on them. This file holds no code. Sections G to K of the original inventory (work Kiro built on Nov 25 and 26) are left out because they are not being rewritten.

Shared background for sections A to D (all Kiro-authored unless said; given here because the Claude code reads it):

- The report page (`GET /grade/:id`, finished check) holds one `<section class="health" aria-labelledby="health-title">` with: `h2#health-title` "Health of your setup"; `p.hint.health-intro`; optionally `p.health-note.health-old`; then `div.health-layout` holding `div.health-list` and `div.health-map#health-map[aria-hidden="true"]`. On screen the list is first in the HTML; CSS shows the map first (above the list on narrow screens, beside it in a second column from 960 px, where the map is sticky).
- `div.health-list` holds one `div.health-group.health-{status}#health-g-{id}[data-main-id="{id}"]` per main check (ids: `website`, `ai`, `google`, `reviews`, `details`, `links`, `listing`; an agency report has no `listing`). Each group has an `h3` (symbol span `.health-sym`, name span `.health-group-name` ending with a colon, status words span `.health-status`), optional `h4.health-cluster` subheadings and `p.health-why` notes, one or more `ul.health-rows` (with `health-rows-good` when every row in it is green), and a last link `a.health-back[href="#health-map"]` "Back to the map" (shown on phones only).
- Each row is `li.health-row.health-{status}[data-drill-sub="{check name}"]` with `.health-sym`, `strong.health-row-name` ("{name}:"), `span.health-status`, optional `span.health-why`, optional `span.health-fix` ("Fix: ..." in the full report, never for `info`), and in the full report the drill panel (section B).
- Status values everywhere: `good`, `partly`, `missing`, `not_checked`, `info`. Symbols: ✓ ! ✕ ? i.
- `div.health-map` holds `div.health-art` (with `div.health-orb-host[data-health-orb]`, `svg.health-svg.health-svg-full`, `svg.health-svg.health-svg-phone`), then `p.health-caption[aria-hidden][data-health-caption]`, `p.health-tap` and `p.health-click`.
- In both drawings each main check is `g.health-branch[data-main="{id}"]` holding its line to the middle and `a.health-node-link[href="#health-g-{id}"][tabindex="-1"]` around `g.health-node.health-node-{status}[data-name]` (a `title`, a ring circle, a symbol, the name on one or two lines, the status words). The wide drawing also has one small dot per check (`g.health-sub.health-sub-{status}` with a `title`). The phone drawing has main circles only.
- Geometry of the drawings (exported `MAP_SIZES` in `server/lib/health-map.js`): wide drawing is a 1000 by 1000 unit square, main circles 280 units from the middle, circle radius 86. Phone drawing shows a 700 by 700 unit window starting 150 units in, main circles 253 units from the middle, circle radius 96. The middle is at 500, 500; the middle circle has radius 110 (its halo 150). The first main circle is straight up; the rest follow clockwise at equal angles. In the wide drawing the static small dots sit 150 units from their main circle's middle with radius 14, spread over an arc of 9 degrees per extra dot (150 degrees at most), on the side away from the middle.
- CSS switches the drawings at 600 px: at 600 px or less the wide drawing and the static dots are hidden, the phone drawing shows, `p.health-tap` shows and `p.health-click` hides, and the "Back to the map" links show. Hints at HEAD: `TAP_HINT` "Tap a circle to see its checks." and `CLICK_HINT` "Click a circle to see its checks."
- Scripts on the report page, in this order, all as `<script type="module">` at the end of the page: `/js/grade.js`, `/js/health-orb.js`, `/js/health-drill.js`, `/js/health-interact.js`, `/js/health-scan.js`, `/js/report-tools.js`. The "Checking..." page loads the first five (not report-tools).
- `public/js/report-tools.js` (Kiro): at 40rem (640 px) or less it adds `health-collapsed` to `.health-list` and shows the button `[data-health-show-all]` ("Show all {n} checks"); a tap removes `health-collapsed` and hides the button for good. CSS: a collapsed list shows only each group's `h3`, except a group that has the class `drill-expanded`, which shows whole.
- `public/js/health-scan.js` (Kiro): the one-time 3 second "scan" when the map first comes half into view; adds `health-scanning` to the section and `health-on` to branches, writes the caption, then removes all of it.

### A. The tap-to-open layer on the health map drawing (`public/js/health-interact.js`)

Authorship: 373 of 434 lines Claude (d5c4956, e341ee6, b60765d, 9039eea, 893c7d4). Paired CSS: the `.interact-*` rules (style.css 2904-2967 and the print rule at 2971, all Claude). Paired server lines: `HEALTH_INTERACT_SCRIPT` export and its two places in script lists (grade-html.js 272, 1765-1766, Claude; the report page's own script list is a Kiro line). Paired test: `test/health-interact.test.js` (Claude, whole file).

What the user sees and can do
1. Nothing changes on the page until the health section first comes into view. From then on an invisible layer sits exactly over the drawing.
2. Tap or click a main circle. It "opens":
   - a ring in the circle's status color appears on it and slowly pulses (about 6 percent bigger and smaller), with three faint wider rings around it;
   - every other main circle gets a faint outline in its own status color;
   - the circle's checks appear as small round dots on an arc near the circle, each joined to the circle by a thin dashed line, each showing its status symbol (✓ ! ✕ ? i) in its status color on a dark fill;
   - the dots sway gently (a few degrees) and the whole opening eases in over roughly one second;
   - in the list, that check's group is marked open and every other group is dimmed to 20 percent and cannot be clicked;
   - the moving dots on the drawing's lines pause.
3. Tap the same circle again, or tap an empty part of the drawing: it closes (the ring and dots fade out, the list is back to normal, the moving dots resume).
4. Tap a different circle while one is open: the new one opens instead. (At HEAD the list marks go wrong here, see Appendix 3 item 1.)
5. Tap one of the small dots of the open circle: a pop-up opens over the whole page (dark see-through backdrop with blur, a centered card at most 28rem wide and 80 percent of the screen high, scrolling inside if needed). The card shows: a round "×" close button (label "Close") at the top right; a title line with a small colored status dot and the check's name; under it the check's status words; then the same content as that check's drill panel in the list (section B: status line, fix line, "Check again" button or hint, "Contact us" line, "← Back" button). The tapped dot pulses and gets a heavier ring while its pop-up is open.
6. The pop-up closes with the "×" button, with a tap on the backdrop outside the card, or with Escape. The circle stays open.
7. Escape (while focus is inside the health section): first press closes the pop-up if one is open; otherwise it closes the open circle.
8. Hover (mouse): the cursor is a hand over a main circle or over a dot of the open circle, and an arrow elsewhere on the drawing.
9. Keyboard: the layer itself cannot be focused. The circles' links in the drawing have `tabindex="-1"`. Keyboard users open groups from the list headings (section B). When a pop-up opens, focus moves to the pop-up.
10. Free (locked) report: rows have no drill panels, so tapping a dot does nothing; circles still open and show dots.
11. Phone width (390 px, the phone drawing is showing): the same behavior, but the dots open toward the middle of the map (there is no room outside the circles). Desktop width (1280 px, the wide drawing): the dots open away from the middle, on top of the drawing's own static small dots.
12. Resize or rotate: the layer follows the size of the drawing and switches between the phone and the wide geometry when CSS switches the drawings.
13. Reduced motion: nothing is ever drawn on the layer (no ring, no dots). Taps on a circle still mark the list group open and dim the others. A dot can't be tapped because it was never drawn. (See Appendix 3 item 4.)
14. No JavaScript, or no canvas support: the drawing's circle links jump to the group in the list (`#health-g-{id}`), which gets the browser's `:target` outline; on phones each group has "Back to the map".

Inputs it reads
- The first `.health` on the page; inside it `.health-art` (required), every `.health-group[data-main-id]` (at least one required), `.health-svg-phone` (to know which drawing is showing: the phone one when its computed `display` is not `none`), and every `.health-node-link` in the art box with its nearest ancestor `[data-main]`.
- A model built once, when it starts, from the list: for each group its id (`data-main-id`), its status (the group's first class that starts with `health-` and is not `health-group`, minus the prefix; `not_checked` if none), its name (text of `h3 .health-group-name` without the last colon; the id if missing) and its status words (text of `h3 .health-status`); for each `.health-row[data-drill-sub]` in it: the name (the attribute), the status (same class rule, with `health-row` skipped), the status words (the row's first `.health-status`) and the inner HTML of its `.health-drill-panel` ('' when there is none).
- The geometry of the two drawings, which must equal `MAP_SIZES` on the server (wide: view 1000, offset 0, main circles at 280, radius 86, dots outward; phone: view 700, offset 150, main circles at 253, radius 96, dots inward). The drawing is fitted like the SVG: the largest centered square that fits the art box.
- `prefers-reduced-motion`, `window.devicePixelRatio` (the layer's pixel size uses at most 2), `IntersectionObserver` and `MutationObserver` when present.
- It calls no endpoint and stores nothing.

Dot placement rules at HEAD (both drawings)
- Dot radius: 18 units. Arc: 9 degrees for each dot after the first, 150 degrees at most, centered on the direction away from the middle (wide) or toward the middle (phone). One dot sits exactly on that direction.
- Distance from the open circle's middle: the larger of (a) 100 units growing to 150 as it opens and (b) "clear of the circle": the circle's radius plus its 6 percent pulse, plus the three glow rings (8 units each), plus the dot's radius, plus 4 units. With today's numbers that is 150 units in both drawings.
- The line from the circle to each dot starts 4 units outside the circle and stops just short of the dot.
- A tap counts as on a main circle when it is inside the circle's radius (main circles are tested first, open or not). A tap counts as on a dot when it is within the dot's drawn radius plus 10 device pixels; only the open circle's dots can be tapped.
- No canvas text ever repeats a circle's name or status words (the drawing underneath shows them once).
- Colors: good `#4ADE80`, partly `#FBBF24`, missing `#F87171`, not checked `#94A3B8`, info `#67E8F9`; dot fill dark navy at about 90 percent.
- Speed: at most 15 drawn frames a second; no blur or shadow effects on the canvas (they froze slow machines).

Outputs and contract
- Marks the section `data-interact-started="1"` (so it starts once per section). A page-wide observer starts it again whenever no started section exists (a new report swapped into the page).
- Adds one `<canvas aria-hidden="true">` as the last child of `.health-art`, absolutely placed over the whole box, above the SVG (stack level 2; the SVG is 1, the orb canvas 0), taking pointer events.
- Adds one `<div class="interact-panel" hidden role="dialog" aria-label="Health check details" tabindex="-1">` as the last child of `.health-map`. When shown it holds `div.interact-panel-inner` with `button.interact-panel-close[type=button][aria-label="Close"]` ("×"), `h4.interact-panel-title` (a `span.interact-dot.interact-dot-{status}` then the check's name as text), `p.interact-panel-label` (status words as text) and `div.interact-panel-body` (the copied panel HTML). Name and status words are escaped as text; the body is the server's own already-escaped HTML.
- Classes on the section while a circle is open: `health-paused` and `health-drilled`. On the open group: `drill-expanded` and `aria-expanded="true"`. On the other groups: `drill-faded`. On close all of these are removed.
- Events handled: `click` and `mousemove` on the canvas; `click` on each `.health-node-link` (the jump is prevented and that circle opens); `keydown` Escape on the section; `click` on the pop-up backdrop; `click` on the pop-up's close button. It fires no custom events.

Who depends on it, and what it depends on
- Depends on the list markup and the drill panels from `server/lib/health-map.js` (section B), on `MAP_SIZES`, and on the CSS that shows one of the two drawings.
- The classes it sets are styled by section B's CSS (`.drill-faded`, `.drill-expanded`, `.health-drilled`) and by Kiro's rules (`.health-paused .health-flow` pauses the moving dots; a collapsed phone list shows a `drill-expanded` group whole).
- `health-drill.js` (section B) sets and clears the same classes on its own, with its own memory of what is open. The two scripts do not talk to each other (Appendix 3 item 2).
- `health-orb.js` also toggles `health-paused` (off screen). `health-scan.js` adds and removes `health-scanning` and `health-on`; the layer does not look at them.
- Nothing on the server reads anything this script writes.

Tests that cover it
- `test/health-interact.test.js` (Claude, 10 tests, all read source text): the file is under 16,000 characters; it contains the words `prefers-reduced-motion`, `Escape`, `health-paused`, `focus()`, `MutationObserver`, `requestAnimationFrame`, `aria-`; the names `extractModel`, `nodePositions`, `polar`, `getNodeAt`, `drawActiveNode`, `drawSubNodes`, `pulseAngle`, `subOrbitAngle`, `showPanel`, `hidePanel`, `COLORS`, `lineWidth`; the strings `data-main-id`, `data-drill-sub`, `health-drill-panel`, `health-node-link`, `data-main`, `interact-panel`, `click`, `mousemove`, `280`, `1000`; the words good, partly, missing in that order; the cyan color 67E8F9; "role" followed later by "dialog". The stylesheet has `.interact-panel`, `.interact-panel-inner`, `.interact-panel-close`, `.interact-panel-title`, `.interact-dot`, `.interact-panel-body` and the word `backdrop-filter`. `grade-html.js` contains `HEALTH_INTERACT_SCRIPT` and `health-interact.js`.
- `test/final-read-fixes.test.js` (Kiro): "ship 1" (the file contains the exact call that adds the class `drill-expanded`); "ship 2" (at least six arc drawing calls and every one clamps its radius at 0 in one fixed written form; a named old form is absent); "ship 3" (no canvas text of a circle's name or label; the two geometry table rows in one fixed written form; the string `.health-svg-phone`; the "clear of the circle" rule in one fixed written form; the server's `MAP_SIZES` rows).
- `test/judge-fixes-1.test.js` (Kiro) "judge 9": under 16,000 characters; the same fixed written forms for the "clear" rule, the wide geometry row and the clamped arcs.
- Size at HEAD: 15,190 characters (limit: under 16,000).
- See Appendix 2 for what these pins mean for a rewrite.

Edge cases handled
- No `.health`, no groups, no `.health-art`: does nothing.
- Starts once per section; starts again after the report is swapped in.
- Drawing waits for the section to come into view (or starts at once without `IntersectionObserver`).
- The layout is worked out again only when the box size or the drawing kind changes.
- A radius can never be negative (an old crash on small dots).
- A check with no panel (free report): the dot shows but opens nothing.
- Many checks: the arc stops growing at 150 degrees, so dots then sit closer together (the Website group has about 22 rows; at 18 units radius they overlap, see known problems).

Known problems and the desired behavior (from the backlog and from `git show d172239`, in words)
- Backlog: "Phone health map: when a circle is open, its ring of small dots sits toward the middle and brushes the neighboring circles." At HEAD the phone dots land about 103 units from the map's middle, which is inside the middle circle (radius 110), so they cover the business name and score, and a wide arc reaches the circles on both sides.
- Desired on the phone drawing (commit d172239, not to be merged; its own test file `test/polish2-pages.test.js` exists only on `origin/polish-2`):
  - the small dots are half as big (radius 9 units instead of 18);
  - they sit in the gap between the open circle and the middle circle: just past the open circle and its pulse (the circle's radius plus 6 percent, plus the dot's radius, plus 12 units), so they stop short of the middle circle;
  - they spread over 90 degrees at most (not 150), so the end dots stay clear of the circles on both sides;
  - when there are many dots they get smaller instead of covering each other (each dot's radius is at most half the spacing along the arc; checked for 22 dots);
  - they do not sway on the phone;
  - the symbol in a dot scales with the dot;
  - the wide drawing is unchanged.
- Desired (same commit): after "Show all {n} checks" no group of the list stays dimmed, whichever circle is open. In that commit the "Show all" tap also marks the list `health-all-shown`, and a rule placed after the dimming rule gives every `drill-faded` group inside such a list full strength and makes it clickable again. (The mark is set by `report-tools.js`, a Kiro file.)
- Desired (polish 2, commit ac7f05a): the hint under the map says "Tap a circle to see its checks." at every width, so `CLICK_HINT` has the same words as `TAP_HINT`.
- Backlog: "There is no way to collapse the list again after "Show all N checks"."

### B. The drill-down in the list: server panels and `public/js/health-drill.js`

Authorship: `health-drill.js` whole file Claude (16faae9, plus 3 lines of b60765d). Server: `server/lib/health-map.js` lines 362-383 (the panel builder), 386-387, 390, 419, 424 and the option names on line 584 (16faae9); `server/lib/grade-html.js` 1596-1598 (passing the grade id and contact email) and 1762-1763 (`HEALTH_DRILL_SCRIPT`). CSS: style.css 2846-2860, 2864-2902, 2969-2978 (Claude). Tests: `test/health-drill.test.js` (Claude, whole file).

B1. Server HTML (what the page holds before any script runs)
- Every row carries `data-drill-sub="{check name}"` (escaped), in the free report too. Every group carries `data-main-id="{id}"`.
- Full report only: each row ends with a panel `div.health-drill-panel` that has the `hidden` attribute. In order it holds:
  1. `p.drill-status.drill-status-{status}`: the status symbol, the check's name in bold with a colon, then its status words.
  2. One of: for a green row `p.drill-fix.drill-fix-good` "This one’s good — no changes needed." (with a curly apostrophe and a long dash); for any other row that has a fix sentence `p.drill-fix` "How to fix it:" in bold, then the fix sentence; otherwise nothing.
  3. With a grade id: `form.drill-recheck[method=post][action="/grade/{id}/recheck"]` with one submit button "Check again" (classes `btn btn-sm`). Without a grade id: `p.drill-recheck.hint` "Run a new check to see if this improved."
  4. With a contact email: `p.drill-help` "Want someone to handle this? " and a `mailto:` link "Contact us". Without one: nothing.
  5. `button.drill-back[type=button][aria-label="Back"]` "← Back".
- Free (locked) report: no panels at all.
- `healthMapHtml(model, opts)` options added for this: `gradeId`, `contactEmail` (and `mapFirst`, section G). `reportPage` passes the grade's id and the site's contact email.
- Everything typed by a user is escaped.

B2. What the user sees and can do with the script
1. Each group heading (`h3`) in the list becomes a button: hand cursor, reachable with Tab, opens with a click, Enter or Space.
2. Opening a group: every other group dims to 20 percent and cannot be clicked; the orb in the middle of the drawing dims to 20 percent; the moving dots pause; a round "×" button (label "Close drill-down") appears at the top right of the health section; focus moves to the first row of the opened group.
3. Opening the group that is already open closes it. Opening another group closes the first one.
4. Closing: the "×" button, Escape (focus inside the section), or a click anywhere outside the health section. After "×" or Escape, focus goes back to that group's heading.
5. Each row with `data-drill-sub` is reachable with Tab and has a hand cursor and a faint hover background and a focus outline. A click on the row (not on a link, button or form inside it), or Enter or Space on it, opens its panel right under the row: the row gets a highlight, the panel shows, focus moves to the panel. Only one panel is open at a time. The same action again, the panel's "← Back" button, or Escape closes it and puts focus back on the row. Rows work whether or not a group is "open" (rows of dimmed groups can't be clicked).
6. "Check again" in a panel posts to the existing recheck route (reads the website again, keeps the AI answers); the report then shows "Checking your website again. This page updates by itself." (existing behavior).
7. Phone (390 px): the list starts collapsed to headings (report-tools.js). Tapping a heading opens that group whole (it is exempt from the collapse) and dims the others. Desktop (1280 px): the list is whole; opening a group only dims the others.
8. Reduced motion: the same, with no fade (CSS turns the transitions off).
9. Print: the "×" button, every panel and every "Back" button are hidden; no group is dimmed on paper.
10. No JavaScript: headings are plain headings, rows are plain rows, panels stay hidden; nothing is lost because each row already shows its status, reason and "Fix:" sentence.

Inputs
- `.health`, its `.health-group[data-main-id]` elements, each group's `h3`, every `.health-row[data-drill-sub]`, each row's `.health-drill-panel` and `.drill-back`, and `[data-health-orb]`.
- `prefers-reduced-motion` is read but not used by the script itself.
- No endpoint is called by the script. It writes no text or HTML into the page (a test checks this); the only element it creates is the close button with the "×" character.

Outputs and contract
- Section: `data-drill-started="1"` (starts once per section; a page-wide observer starts it again for a new section), classes `health-drilled` and `health-paused` while a group is open.
- Close button: `button.drill-close[type=button][aria-label="Close drill-down"]`, `hidden` when nothing is open, appended to the section. (Kiro CSS keeps it hidden while it has `hidden` and makes the section its positioning box.)
- Headings: `role="button"`, `tabindex="0"`, `aria-expanded="false"`, hand cursor.
- Groups: `drill-expanded` plus `aria-expanded="true"` on the open one, `drill-faded` on the others.
- Rows: `tabindex="0"`, hand cursor, class `drill-row-active` while their panel is open. Panels: `hidden` removed while open, `tabindex="-1"`.
- Orb host: inline opacity 0.2 while a group is open.

Who depends on it
- CSS (Claude): `.drill-faded` (20 percent, no pointer events, 400 ms fade), `.drill-expanded`, `.health-drilled .health-group:not(.drill-expanded)` (tighter spacing), `.drill-close`, `.health-row[data-drill-sub]` (hover, focus outline), `.drill-row-active`, `.health-drill-panel`, `.drill-status` and `.drill-status-{status}`, `.drill-fix`, `.drill-fix-good`, `.drill-recheck`, `.drill-recheck .btn`, `.drill-recheck.hint`, `.drill-help`, `.drill-back`; print and reduced-motion rules for them.
- CSS (Kiro): `.drill-close[hidden]`, `.health { position: relative; }`, and the phone collapse rule that exempts `.drill-expanded`.
- `health-interact.js` reads `data-main-id`, `data-drill-sub` and the panels' HTML, and sets the same classes.
- Route `POST /grade/:id/recheck` (Kiro) receives the panel's form.

Tests
- `test/health-drill.test.js` (Claude, 11 tests): the full report has `data-main-id` for all seven groups; every row has `data-drill-sub`; panels exist and every one is hidden; a panel has a status line, a back button and the recheck form with the grade id; the help line and `mailto:` link show with a contact email and are absent without one; the source of `health-map.js` contains the green-row class and the words "no changes needed"; the free report has no panels; without a grade id the hint "Run a new check to see if this improved" shows; `health-drill.js` is under 8,000 characters (6,000 at HEAD), contains none of `innerHTML`, `textContent`, `insertAdjacentHTML`, `document.write`, and contains `prefers-reduced-motion`, `Escape`, the words Enter and Space on one line, `health-paused`, `focus()`, `MutationObserver`; the stylesheet has `.drill-faded`, `.drill-expanded`, `.drill-close`, `.health-drill-panel`, `.drill-row-active`, `.drill-back` and a print rule that hides `.drill-close`.
- `test/final-read-fixes.test.js` (Kiro): "item 1" (the two Kiro CSS rules above); "ship 1" (both scripts contain the exact call that adds `drill-expanded`; the collapse rule in its exact form).
- Older Kiro tests that this feature broke are listed in Appendix 1 (10 of the 13 failures at HEAD).

Known problems (from the backlog, the tests and reading)
- Backlog: "Two of the 10 older failing tests fail because 47 hidden "Check again" forms are in the no-website report's HTML. Never visible, but worth removing." Every row's panel carries its own form, also on a report with no website, where there is nothing to read again.
- Polish 2 (ac7f05a): the green-row sentence should have no dash: "This one’s good. No changes needed."
- Without a grade id the hint says "Run a new check" as plain words; an older rule (and test) says every "Run a new check" in the health section is the report's own link.
- More in Appendix 3 (items 2, 5, 6, 7).

### C. The globe behind the middle of the map (`public/js/health-orb.js`, drawing part)

Authorship: 175 of 273 lines Claude (ad5b10f the drawing; 893c7d4, b60765d, 5bb212d speed fixes). The start/stop life cycle is Kiro's. CSS lines by Claude: 2741 (the map panel: dark background, rounded corners, soft cyan glow and thin cyan border, content clipped), 2750 (the orb host covers the middle 40 percent of the art box), 2791-2792, 2794, 2806-2808 (glow filters replaced by plain strokes: orb outline 3 wide, halo 2 wide at 30 percent, score text with a panel-colored outline, good/partly/missing rings 4 wide).

What the user sees
- Behind the middle circle of the map a see-through wireframe globe turns slowly: six latitude rings and ten meridians in faint cyan (only the near side is drawn), three bright arc segments (cyan, amber, green) sweeping around it at slightly different speeds and fading in and out, thirty small sparkle points that are brighter and bigger on the near side, a faint outer glow and a softly pulsing glow at the center.
- It is decoration only: `aria-hidden`, no words, no interaction.
- It does not draw until the health section is on screen; it stops while the section is off screen or the tab is hidden, and starts again when it is back.
- Reduced motion: no globe at all (the script adds nothing, and CSS hides the host). If reduced motion is turned on mid-visit the globe is removed.
- No canvas support: nothing is added.
- Print: the host is hidden.
- Phone: the host is the middle 31.4 percent of the art box (Kiro CSS); the same drawing, smaller.

Inputs: every `[data-health-orb]` element; its nearest `.health` section; `prefers-reduced-motion`; `devicePixelRatio` (at most 2); `IntersectionObserver`; `document.hidden`.
Outputs: one `<canvas aria-hidden="true">` inside the host; `data-orb-started="1"` on the host (cleared when it stops); toggles `health-paused` on the section when the section goes off or on screen.
Limits (Claude's speed fixes): at most 15 drawn frames a second; no blur or shadow effects; 30 sparkle points; canvas pixels at most 2 per CSS pixel; it starts paused and the first look at the section starts it.

Depends on / depended on by: `server/lib/health-map.js` renders the host; `HEALTH_ORB_SCRIPT` (Kiro) loads it; `.health-paused .health-flow` (Kiro CSS) pauses the moving line dots; sections A and B also add and remove `health-paused` (Appendix 3 item 3).

Tests
- `test/health-map.test.js` (Kiro) "V1/V6": the file has none of `innerHTML`, `textContent`, `insertAdjacentHTML`, `document.write`, `fetch(`; it contains `prefers-reduced-motion: reduce`, `getContext`, `IntersectionObserver`, `health-paused`, `orbs.delete(host)`; four fixed written forms for the life cycle (stop when the host has left the page; cancel a pending frame before asking for the next; remove the visibility listener; remove the motion listener; the start function first stops every orb whose host has left); under 12,000 characters. All of the pinned forms sit on Kiro's own lines today.
- `test/grade-signals-flow.test.js` (line 386, Claude): the orb script file is not empty and under 12,000 characters (9,262 at HEAD).
- `test/health-map.test.js` "the CSS: ..." and `test/site-look-1a.test.js` "1.6": the reduced-motion block hides `.health-orb-host`.
- `test/agency-report.test.js` 13.4 and K5-K7 (Kiro): print hides `.health-orb-host`; in print the orb name and score have no outline.

### D. The "Checking..." page: progress bar and light polling (`public/js/grade.js`, `scanPage`, CSS)

Authorship: `public/js/grade.js` 103 of 167 lines Claude (7d7178d, 28baec3, 6f47220, 5bb212d, b60765d). The copy buttons at the top and the "report is open" note at the bottom are Kiro's. Server: `server/lib/grade-html.js` 250-256, 258-265 (28baec3, 6f47220, d2ccd4a) and the script list on 272 (d5c4956). CSS: style.css 1044-1108 (28baec3).

What the user sees
1. After "Check my business" the page "Checking {business name}" shows a horizontal progress bar with a percent number to its right, the line "This can take up to a minute. We're asking AI assistants about your business.", and the numbered list of five steps, each with a mark word and a name, and a finding once it is done.
2. The bar is a cyan band with a moving shimmer and a soft pulsing glow at its leading edge. It grows smoothly (0.6 seconds) each time a step finishes. The number is cyan, bold, with fixed-width digits.
3. The percent is finished steps divided by all steps (five), rounded. It never shows more than 95 until the check is really done (the last step is recorded a moment before the check is marked done).
4. Every 2 seconds the page asks the server how far the check is. Steps that finished change their mark to "Done", "Skipped" or "Problem" and show their finding; the first step that is not finished shows "Working". Only these words change; the page is not rebuilt.
5. When the server says the check is done, the browser reloads the page once, and the finished report (or the "did not finish" page) loads the normal way.
6. Reduced motion: the bar does not shimmer or pulse (the glow stays at half strength); it still grows.
7. No JavaScript: the page reloads itself every 3 seconds (existing `noscript` refresh), and the server renders the bar and the steps fresh each time, capped at 95.
8. Phone and desktop: the same; the bar fills the width beside the number.

The step words (Kiro's `stepNames`, used to match): "Finding your website", "Reading your home page", "Checking what AI is allowed to read", "Asking AI to name the best {service} in {city}" (or "Asking AI who does what you described in {city}", section F), "Drafting your free directory listing". A check waiting in line shows an extra first item "You're in line. Your check starts in a moment." with the mark "Working".

Server markup (contract)
- `section.grade-scan[data-grade-scan][data-status-url="/grade/{id}/status.json"][data-total-steps="{count}"][data-done-steps="{count}"]`
- `h1` "Checking {name}"
- `div.scan-progress-wrap` holding `div.scan-progress-bar[role="progressbar"][aria-valuenow="{pct}"][aria-valuemin="0"][aria-valuemax="100"]` with the inline custom property `--pct` set to the percent, and inside it `div.scan-progress-fill` and `div.scan-progress-glow`; then `span.scan-progress-label` "{pct}%".
- `p.tagline` with the sentence above.
- `ol.grade-steps` of `li.grade-step` with one state class set (`waiting`, `running`, `done`, `done skipped`, `done failed`; plus `grade-step-line` for the in-line item), each holding `span.step-mark` ("Waiting", "Working", "Done", "Skipped", "Problem"), `span.step-name` and, when there is one, `span.finding`.
- The page loads `/js/grade.js`, then the orb, drill, interact and scan scripts (they do nothing until a health map is on the page).

Endpoint the script calls
- `GET /grade/{id}/status.json` (Kiro), with `Accept: application/json`, same-origin credentials. Answer: `{ "status": "running" | "done" | "failed", "steps": [ { "name", "state", "ms", "finding" } ], "done": true|false }` and `"queued": true` only while waiting in line. `done` is true whenever the status is not running. An unknown id gives 404 `{ "error": "Not found" }`.
- Timing: first request 2 seconds after the page loads, then every 2 seconds, at most 150 requests (about 5 minutes), then it stops quietly. A failed request or a non-200 answer is skipped and the next one still runs. No back-off.
- Stop condition: `done` is true, then one full page reload.

What the script changes on each answer
- Bar: the fill's width, the `--pct` property on the bar, `aria-valuenow`, the glow's position (2rem behind the leading edge) and the label text.
- Steps (only when the number of recorded steps changed): matches each `li.grade-step` to a recorded step by the exact text of its `.step-name`; sets the item's classes and the mark word; adds or updates `span.finding` with the finding as text; marks the first unmatched item as running with "Working".

After "Check again" on a report (the recheck watcher, same file)
- When the page holds an element with `data-grade-rechecking` (the notices "Checking your website again. This page updates by itself.", "{names} is/are still answering. This page updates by itself.", "The other questions are still being answered. This page updates by itself."), the script fetches the same page's HTML every 5 seconds (first after 5 seconds, at most 60 times, about 5 minutes). When the fetched HTML no longer contains `data-grade-rechecking`, it reloads the page once. Errors are skipped.

Tests
- No test reads `public/js/grade.js` and no test names `scan-progress`, `data-total-steps` or `data-status-url`. The status endpoint is covered by Kiro tests (`grade-flow`, `grade-load`, `grade-alerts`, `grade-lead`, `grade-live-cap`, `grade-open-pages`, `grade-review-fixes`).
- `test/health-scan.test.js` (Kiro) "batch 3 X2" checks that the Checking page loads the scan script.
- `test/site-look-1a.test.js` "1.5" (no font under 12 px) and "1.6" (reduced motion) apply to the progress CSS.
- `test/grade-about-field.test.js` checks the scan page escapes hostile text.

Edge cases and leftovers
- A function that would fetch the page and replace the `<main>` content in place is still in the file but nothing calls it any more (mixed Kiro and Claude lines; the Kiro comment above the script list in `scanPage` still says the report is "swapped into this page"). Decide: remove it, or keep it out of the spec.
- `data-done-steps` is rendered but never read.
- While a check waits in line and then starts, the extra "You're in line" item stays on the page until the reload at the end (Appendix 3 item 9).
- The server may show two steps "Working" at once (step 4 while an earlier one is open); the script only ever marks one.
- The progress colors are written as literal colors, not theme tokens (the bar is outside the "theme block" that the token test reads).

### E. Speed settings and wording (28baec3, 7d7178d, f0b1034)

- `server/lib/config.js`: `DEFAULT_GRADE_MAIN_ASKS` is 1 (the free question is asked once of the main assistant unless `GRADE_MAIN_ASKS` is 1, 2 or 3). Any other value warns with exactly "GRADE_MAIN_ASKS must be 1, 2 or 3; using 1." (the bad value is never echoed) and gives 1. The comment above says "Unset gives 1".
- `server/lib/grader.js` line 49: the main AI ask gives up after 45 seconds.
- `server/app.js` line 170: when the app is built without a list of extra assistants, it makes the real ones from the config (second opinions on); a test can still pass its own list.
- `server/lib/grade-html.js` line 197, the form's intro: "Get a free check in about a minute. We ask AI assistants to name the best businesses like yours in your city, and see if they name you. We also look at what AI can read on your website."
- `server/lib/grade-html.js` line 265: "This can take up to a minute. We're asking AI assistants about your business."
- `README.md`: the settings table row for `GRADE_MAIN_ASKS` shows the default `1`.
- Tests: `test/grade-main-asks-setting.test.js` (10 Claude lines inside Kiro tests): unset, empty or blank gives 1 with no warning; 1, 2, 3 are read as given; 0, 4, "x" and the like give 1 with one warning that names the setting and never the value, the same message whatever was typed; `configFromEnv` reads `gradeMainAsks`; the README lists the setting with default `1`. Also `test/grade-main-asks.test.js` (Kiro).
- Known problem (backlog): with one ask the report says "asked once: 1 of 1." and should read "asked once: named." or similar. Polish 2 (20d7925) notes the README's other mentions of the default said 3.

### F. The owner's own words ("about" field, b5061c9)

Authorship: `server/lib/grader.js` 179-180, 182, 192, 197, 465, 467, 485, 488-489, 505 and line 2035 (through the revert cdff3fe); `server/lib/grade-html.js` line 200; `test/grade-about-field.test.js` 44 lines. The rest of the feature (the form field, the questions' wording, the "usable" rule, "Start again", prefill) was finished by Kiro.

Behavior
- The check form has an optional text field `about` (id `g-about`), label "Describe what you do, in your own words (optional)", hint "One sentence is plenty. Example: We pressure wash driveways and soft-wash roofs." It has no `maxlength`.
- The typed text is cleaned like the other fields (trimmed, line breaks and control characters flattened). Empty means the field is left off the stored check entirely, so old checks and checks without it behave exactly as before.
- More than 200 characters (counted as code points, so emoji count once) is an error on the field: "Shorten this to 200 characters or fewer." The form's top error line "Please fix the problems below." shows when any of name, city, state, service, about or website has an error.
- When the words are usable (not empty, and no phone number, email, web address or emoji in them; Kiro's rule), the questions use them as typed, without closing punctuation, inside one pair of double quotes; a double quote the owner typed becomes a single quote:
  - free question: "Who are the best businesses in {city}, {state} that do this: "{words}"? Name your top 5."
  - the two later questions: "I'm looking for a business in {city}, {state} that does this: "{words}". Which ones would you recommend?" and "Which businesses in {city}, {state} that do this do people recommend most: "{words}"?"
  - step 4 on the Checking page: "Asking AI who does what you described in {city}" (never the owner's words).
- Otherwise the questions and step 4 are exactly as before ("Who are the best {service} in {city}, {state}? Name your top 5.", "Asking AI to name the best {service} in {city}").
- "Checked recently" rule: two checks are the same business only if their `about` words are equal too (no words equals no words). The same words within 7 days gives the "checked recently" page; different words run a new check.
- Tests: `test/grade-about-field.test.js` (see the assertion list: kept, trimmed; absent leaves everything as before; 200 fine, 201 error with the exact message; quotes hold exactly the owner's words; no line break can split a question; the form shows and escapes the field; the POST route stores it; repeat-check rule; "Start again" keeps it as a hidden field, escaped; "Run a new check" (`/grade?from=ID`) prefills it; the report and scan page escape it; no `maxlength`; old stored checks render as before). Also `test/judge-fixes-1.test.js`, `test/grade-fix-pack.test.js`, `test/fix-kit-guard.test.js` use `about` in the fix pack (Kiro features).


### L. Small items

- `server/app.js` 348-351 (4246166): the monthly watch routes are mounted before the Grader's routes, because the Grader's last route answers any other `/grade/...` path with "not found" and `POST /grade/:id/watch` lives in the watch router. Order matters; behavior: watch paths work when the watch add-on is on and fall through to the 404 when it is off.
- `server/lib/config.js` 123 (f0b1034): a comment only.
- `test/fixtures/qr-reference-gpage.json` (fae1b04): a recorded QR code picture for the text `https://g.page/r/abc/review` (error level M, version 3, mask 2, 29 rows of 0 and 1), made on 2026-11-30 with an independent library (python `qrcode` 8.2). `test/qr.test.js` (Kiro) compares the app's own QR output with it. It is data, not code; to re-author it, generate it again with the same independent library and compare.
- `server/lib/agency-report.js` 17: an import of the run-time formatter from `seance-html.js` (part of batch 6).
- Revert artifacts: see 1.3.

## Appendix 1. Test baseline at HEAD (bb4af8a)

Whole suite: 2,406 tests, 2,393 pass, 13 fail. The 13:

Three from Kiro's judge-fixes work in progress (not about Claude code): `test/judge-fixes-1.test.js` "judge 2" at lines 73, 79 and 87.

Ten older Kiro tests broken by the drill-down and pop-up additions (sections A and B). A rewrite can make them pass again if it chooses its markup with them in mind:

| Test (file:line) | What it needs | What breaks it at HEAD |
|---|---|---|
| health-map.test.js:96 "seven main nodes..." | a group opens as `<div class="health-group health-{status}" id="health-g-{id}">` with nothing else in the tag | `data-main-id` in the tag |
| health-map.test.js:295 "V3/H8: the free listing..." | same exact group tag for `listing` | `data-main-id` |
| health-map.test.js:353 "J5, J6, J10..." | group tag ends right after the id | `data-main-id` |
| health-map.test.js:398 "H5: no AI answer..." | same exact group tag for `ai` | `data-main-id` |
| health-map.test.js:187 "color is never the only cue..." | more than 40 rows that open as `<li class="health-row health-{status}">` with nothing else in the tag | `data-drill-sub` in the tag |
| agency-report.test.js:352 "K2..." | a row opens as `<li class="health-row health-partly">` followed directly by the symbol span | `data-drill-sub` |
| health-map.test.js:409 "V10/V11..." | every "Run a new check" in the section is a link | the panel hint "Run a new check to see if this improved." is plain words (shown when there is no grade id) |
| health-map.test.js:226 "the CSS: reduced motion..." | the first reduced-motion block after the comment that opens the health map CSS holds the rules that hide the moving dots and the orb host | the pop-up's own reduced-motion block comes first |
| grade-lead.test.js:202 (line 258) | a no-website report's HTML has no "Check again" anywhere | every row's hidden panel has a "Check again" form |
| grade-review-fixes.test.js:157 (line 164) | same | same |

Open decision (markup): the old Kiro tests want no extra attributes on the group and row tags, while Claude's `health-drill.test.js` and `health-interact.test.js` (and the two scripts) want `data-main-id` and `data-drill-sub` there. Both can't hold with the attributes where they are. A re-implementation could read the group id from the element's own id (`health-g-{id}`) and the check's name from the row's name element, and drop both attributes; then the two Claude-authored test files change with it. `test/final-read-fixes.test.js` (Kiro) does not need the attributes.

## Appendix 2. Tests that read source files as text (they constrain a rewrite)

Kiro-authored pins (already satisfied by Kiro's own lines today; a rewrite of the Claude parts must keep these lines or the tests must change in the same batch):
- `public/js/health-interact.js`: under 16,000 characters (`health-interact.test.js`, `judge-fixes-1.test.js`); the two geometry rows written in one fixed form (final-read-fixes "ship 3", judge 9); the "clear of the circle" rule written in one fixed form (same two tests); the string `.health-svg-phone`; every arc drawing call written with its radius clamped at 0 in one fixed form, at least six such calls, and the old unclamped form absent ("ship 2", judge 9); no canvas text of a circle's `name` or `label` ("ship 3"); the exact call that adds the class `drill-expanded` ("ship 1").
- `public/js/health-drill.js`: the exact call that adds the class `drill-expanded` ("ship 1").
- `public/js/health-orb.js`: the life-cycle forms listed in section C; under 12,000 characters; none of `innerHTML`, `textContent`, `insertAdjacentHTML`, `document.write`, `fetch(`.
- `public/css/style.css`: `.drill-close[hidden] { display: none; }`, `.health { position: relative; }`, the phone collapse rule in its exact form, the `.health-show-all` rule's three properties, and the many exact rules listed in sections G, H, I, J, K.
- `server/lib/health-map.js`: the two `MAP_SIZES` rows in their exact form.

Claude-authored pins (they go away or get rewritten with their test files): the word and name lists in `health-interact.test.js` and `health-drill.test.js` (sections A and B); `site-look-1a` to `1d` source checks (sections H to K).

Pins from the not-merged polish 2 test (`test/polish2-pages.test.js` on `origin/polish-2` only; listed so nobody copies them by accident): it fixes the written form of the phone dot size, the phone ring distance and the 90/150 arc rule in `health-interact.js`, the CSS rule for `health-all-shown`, and the call in `report-tools.js`. Those are code written by Claude; the spec should state the behavior (section A, "Known problems") and let Kiro write its own test.

## Appendix 3. Defects and open decisions found while reading (for the spec writer)

1. Switching circles (section A). Tapping a second circle while one is open adds the "open" mark to the new group and the "dimmed" mark to all others, but never clears the old marks. Result: the first group stays marked open and is also dimmed, and the new group is open but still dimmed and can't be clicked. Desired: exactly one group marked open, and it is never dimmed.
2. Two scripts, one set of marks (sections A and B). `health-interact.js` and `health-drill.js` each keep their own idea of what is open and both write `health-drilled`, `health-paused`, `drill-expanded`, `drill-faded` and `aria-expanded`. Opening by a heading and then tapping a circle (or the other way round) can leave two groups marked, the "×" button missing (only the heading path shows it) and the orb dimmed or not. Desired: one owner of the open/closed state, whichever way it was opened, with the same result (close button, dimming, pause, focus).
3. `health-paused` has three writers (orb off screen, heading drill-down, circle tap). Closing a drill-down removes it even if the section is off screen; coming back on screen removes it even while a circle is open. Harmless today (it only pauses the moving line dots) but worth one rule.
4. Reduced motion (section A). The layer never draws, so an "open" circle shows no ring and no dots, and no dot can be tapped; the list still changes. Desired: a still picture of the open state (ring and dots, no pulse or sway), dots tappable.
5. Pop-up and assistive technology (section A). The pop-up is placed inside `div.health-map`, which is `aria-hidden="true"`, so screen readers can't reach it. It has no `aria-modal`, does not keep Tab inside it, and does not put focus back anywhere when it closes. Its copied "← Back" button does nothing (only the original in the list is wired). Its copied "Check again" form works. Desired: decide whether the pop-up is the right place for this content at all (the same panel already opens in the list), or give it a proper place outside the hidden region with focus handling, and drop or wire the Back button.
6. Heading state (section B). Each heading gets `aria-expanded="false"` once and it is never updated; the open state is written to the group `div`, which has no role. Desired: the heading button says true while its group is open.
7. Rows look clickable when they can't do anything (section B): in the free report every row gets a hand cursor and a Tab stop but has no panel. Also the panel shows "How to fix it:" for an information row (`info`) when the row itself hides its "Fix:" for `info`. The "Check again" button's classes `btn btn-sm` have no base style of their own in the stylesheet (only the size and the pop-up's colors).
8. Tap mapping on high-density screens (section A). The layer's pixel size uses at most 2 device pixels per CSS pixel, but a pointer position is scaled by the full device pixel ratio. On a screen with ratio 3 (most recent phones) taps would be read about 1.5 times too far from the top-left corner, so circles away from that corner would not respond, and the layer also blocks the drawing's own links underneath. This was found by reading, not by testing on a device; check it first on a real phone or with ratio 3 in the browser's device mode.
9. Checking page (section D): the "You're in line" item is never removed by the script; an unused in-place swap function is left in `grade.js`; `data-done-steps` is unused.
10. The layer keeps its frame loop after the health section is removed from the page (a new section gets a new layer and loop). Small leak on the Checking page flow; today that flow reloads the page, so it rarely matters.
11. Tapping a circle on a phone opens the group in the list below the map but does not scroll to it or move focus; with the list collapsed the change may be off screen. Decide whether a tap should bring the opened group into view.
12. `home-network.js` uses a canvas glow on every dot each frame; the health scripts dropped that for speed (section K note).
