/**
 * named-competitors.js: "The other businesses AI named" (addon-named-competitors, with the fixes of 2026-11-29 and
 * the reviews of 2026-11-30). The facts under the "Who AI named" table, from the stored answers only. Pure: no I/O,
 * no AI call, no fetch, nothing stored, nothing logged.
 *
 * The rule behind every choice here: this section makes no statement about what the AI thought of a business. Review 3
 * (2026-11-30) took out every quote. The section gives counts, and a place only when the AI numbered its list and our
 * stored list agrees. When unsure, it shows less.
 *
 *  - namedCompetitors(grade): up to 5 other businesses AI named (never the owner or a near-misspelling of the owner;
 *    LLC, L.L.C., PLLC, Inc, Co, a trailing 's and punctuation do not make a new row), with their counts and places.
 *  - ownerChecksLine(grade, { agency }): the one sentence about the owner's own website checks.
 */

import { answersOf } from './agency-report.js';
import { normalizeForMatch } from './seance.js';
import { scoredResults } from './grader.js';
import { plainText, plainName } from './text-clean.js';
import { createNameGroups, isStreetAddress } from './answer-names.js';
import {
  cautionText, hasCautionWord, isListableName, isOwnerName, mergeKey, listName,
} from './competitor-name.js';

// One name test, one owner test and one merge key for every list of names (competitor-name.js, review 5 part A).
export { cautionText, isListableName, isOwnerName, mergeKey, listName };

/** At most this many businesses are listed. */
export const MAX_REASON_ROWS = 5;
/** A name is shown at most this many code points long. */
export const NAME_MAX = 80;
/** Answers are stored cut at this many code points. An answer that long may have lost its end: it gives no places. */
export const ANSWER_STORE_MAX = 4000;
/** A line is searched only this far (speed). */
const LINE_MAX = 400;
/** Checks that are not about the owner's own website. */
const NOT_WEBSITE_CHECKS = new Set(['ai-named', 'google-profile']);

const cp = s => Array.from(s);
// `plainText` (text-clean.js): control characters become a space; invisible format characters (direction marks,
// zero-width, soft hyphen, the Arabic letter mark U+061C, tag characters) are removed.

/** A name as shown: `plainName` (control and invisible characters removed, spaces collapsed), at most 80 code points. */
export function cleanName(name) {
  return cp(plainName(name)).slice(0, NAME_MAX).join('').trim();
}

// ---- the caution rule (review 2 item 2, review 3 item 3) ---------------------------------------------------------

// The caution words and the clean-up before the test (HTML entities decoded first, review 4 item 2) live in
// competitor-name.js, so a stored name and an answer are tested by the same list. An answer with any of them gives no
// place for any business (it still counts toward "Named in N answers"): we never guess what the AI thought of one.

/**
 * True when an answer gives counts only: it holds a caution word (after `cautionText`), or it was cut at the storage
 * limit (its stored length is at the limit), so its end may be missing.
 */
export function isCautious(answer) {
  const text = String(answer ?? '');
  if (cp(text).length >= ANSWER_STORE_MAX) return true;
  return hasCautionWord(text);
}

// ---- numbered lists (review 2 item 4; unchanged by review 3) -----------------------------------------------------

// A leading list mark ("1." "2)" "-" "*" "•"), heading marks, bold marks and a linked name ("[Ace](https://...)").
const LIST_MARK = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(?:\d{1,3}[.)]|[-*\u2022\u2023\u25E6])\s*/u;
const NUMBERED = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(\d{1,3})[.)]\s+/u;
const prepLine = line => plainText(String(line ?? '').slice(0, LINE_MAX))
  .replace(LIST_MARK, '').replace(/^\[([^\]]+)\]\([^)]*\)/u, '$1').replace(/\*\*|__/gu, '').trim();
const startsWithName = (text, key) => text === key || text.startsWith(`${key} `);

const isHeading = raw => /^\s*#{1,6}\s/u.test(raw) || /^\s*\*\*[^*]+\*\*:?\s*$/u.test(raw);
const isLeadIn = raw => !NUMBERED.test(raw) && !/^\s*[-*\u2022]/u.test(raw) && /:\s*$/u.test(raw.trim());

/**
 * The numbered lines of an answer's first numbered list, as [number, normalized text]. A restart at a number that is
 * not the next one, a heading or a lead-in ends the list. Review 4 item 3: so does any other line that is not part of
 * a list item; only a blank line, a line indented under the item, or a bullet under it keeps the list going.
 */
function firstNumberedList(answer) {
  const out = [];
  let state = 'before';
  let last = 0;
  for (const raw0 of String(answer ?? '').split(/\r?\n/u)) {
    const raw = raw0.slice(0, LINE_MAX);
    const n = NUMBERED.exec(raw);
    if (!n && (isHeading(raw) || isLeadIn(raw))) {
      if (state === 'in') break;
      continue;
    }
    if (!n) {
      if (state === 'in' && raw.trim() !== '' && !/^\s+\S/u.test(raw) && !/^\s*[-*\u2022]\s/u.test(raw)) break;
      continue;
    }
    const num = Number(n[1]);
    if (state === 'before') {
      if (num !== 1) continue;
      state = 'in';
    } else if (num !== last + 1) break;
    last = num;
    const shown = prepLine(raw);
    out.push([num, normalizeForMatch(shown), shown]);
  }
  return out;
}

/**
 * The place (0-based) of each stored competitor in one answer, or null when the answer gives no places: it is not a
 * numbered list, or one of its stored names sits at a different number in the text than in the stored list (with
 * the owner's stored place counted in).
 */
function placesFor(a, names, ownKey, spellings = [], addressKeys = [], ctx = {}) {
  const raw = firstNumberedList(a.answer);
  if (raw.length === 0) return null;
  // Judge fixes part 2 item B: a second spelling of a business already in the list ("1. Perenn ... 3. Perenn Bakery")
  // is the same entry, so it is left out and the places after it move up. Part 2b item C: so is a street address.
  // Part 2c item 6: an address line is found in the text itself too, whether or not it is in the stored list.
  const seenGroups = new Set();
  const list = [];
  let skipped = 0;
  // The longest spelling first, so "Ace Plumbing Supply" is never read as a second "Ace Plumbing".
  const byLength = [...spellings].sort((x, y) => y.key.length - x.key.length);
  let ownSkippedBefore = null;
  for (const [num, text, shown] of raw) {
    const own = Boolean(ownKey) && startsWithName(text, ownKey);
    if (ownSkippedBefore === null && own) ownSkippedBefore = skipped;
    if (!own && (addressKeys.some(k => startsWithName(text, k)) || isStreetAddress(lineName(shown), ctx))) {
      skipped += 1;
      continue;
    }
    const hit = byLength.find(s => startsWithName(text, s.key));
    if (hit && seenGroups.has(hit.gid)) {
      skipped += 1;
      continue;
    }
    if (hit) seenGroups.add(hit.gid);
    list.push([num - skipped, text]);
  }
  const numberOf = key => list.find(([, text]) => startsWithName(text, key))?.[0];
  // Part 2b item C: the owner's place moves up too, past an address or a second spelling before it. Part 2c item 6:
  // when the owner's line is in the list, its place is read there; the stored place must agree with it, counted
  // either before or after the left-out lines.
  let ownAt = Infinity;
  if (a.named === true && Number.isInteger(a.position) && a.position >= 1) {
    const fromStored = [a.position - 1 - (ownSkippedBefore ?? 0), a.position - 1];
    const ownNumber = ownKey ? numberOf(ownKey) : undefined;
    if (ownNumber !== undefined) {
      if (!fromStored.includes(ownNumber - 1)) return null;
      ownAt = ownNumber - 1;
    } else {
      ownAt = fromStored[0];
    }
  }
  const places = new Map();
  for (let idx = 0; idx < names.length; idx += 1) {
    const { key } = names[idx];
    const place = idx + (ownAt <= idx ? 1 : 0);
    const number = numberOf(key);
    if (number === undefined || number !== place + 1) return null;
    places.set(key, place);
  }
  return places;
}

/** Part 2c item 6: the name part of a list line ("4500 Harding Pike - big shop" is "4500 Harding Pike"). */
const lineName = text => String(text ?? '').split(/\s+[-\u2013\u2014]\s+|:\s|\s\(/u)[0].trim();

// The owner test (`isOwnerName`, review 5 item A6: equal, or one letter added, taken out or two neighbors swapped,
// in any trade) is in competitor-name.js, shared with the "Who AI named" table.

// ---- the facts --------------------------------------------------------------------------------------------------

/**
 * @returns {{ total: number, missed: number, rows: Array<{ name: string, count: number, total: number,
 *   firstCount: number, topThreeCount: number, positionCount: number, missedCount: number }> }}
 */
export function namedCompetitors(grade) {
  const answers = answersOf(grade);
  const total = answers.length;
  const missed = answers.filter(a => a.named !== true).length;
  const i = grade?.input ?? {};
  const owner = String(i.name ?? '');
  const ownKey = normalizeForMatch(cleanName(owner));
  // Part 2d item 1: the owner check gets the same service, city, state and website as the answer reader.
  const ctx = { city: i.city, state: i.state, service: i.service, website: i.website };
  const isOwner = name => isOwnerName(name, owner, ctx);
  // Judge fixes part 2 item B: one group per business across every answer ("Perenn" and "Perenn Bakery"), each name
  // compared with the group's first name only (no chaining), shown under the spelling used most.
  const groups = createNameGroups(ctx);

  // Per answer: its stored names (cleaned, owner left out, one per business) and its places (none when cautious, or
  // when a stored name is answer text rather than a business name, review 4 item 1). A street address is never a
  // business (item C): it is left out like the owner, so it never costs the answer its places.
  const perAnswer = answers.map(a => {
    const names = [];
    const spellings = [];
    const seen = new Set();
    let unreadable = false;
    const addressKeys = [];
    for (const raw of Array.isArray(a.competitors) ? a.competitors : []) {
      if (typeof raw !== 'string') continue;
      // Part 2b item C: an address takes no place in the list; the entries after it move up.
      if (isStreetAddress(raw, ctx)) {
        const k = normalizeForMatch(cleanName(raw));
        if (k) addressKeys.push(k);
        continue;
      }
      if (!isListableName(raw)) {
        unreadable = true;
        continue;
      }
      const name = cleanName(raw);
      const mk = mergeKey(name);
      const key = normalizeForMatch(name);
      if (!mk || !key || isOwner(name)) continue;
      const gid = groups.add(name, mk);
      spellings.push({ key, gid });
      if (seen.has(gid)) continue;
      seen.add(gid);
      names.push({ name, gid, key });
    }
    return { a, names, places: unreadable || isCautious(a.answer) ? null : placesFor(a, names, ownKey, spellings, addressKeys, ctx) };
  });

  const rows = new Map();
  for (const p of perAnswer) {
    for (const { gid, key } of p.names) {
      let row = rows.get(gid);
      if (!row) {
        row = { gid, count: 0, firstCount: 0, topThreeCount: 0, positionCount: 0, missedCount: 0, best: Infinity, order: rows.size };
        rows.set(gid, row);
      }
      row.count += 1;
      if (p.a.named !== true) row.missedCount += 1;
      const place = p.places?.get(key);
      if (place !== undefined) {
        row.positionCount += 1;
        if (place === 0) row.firstCount += 1;
        if (place <= 2) row.topThreeCount += 1;
        row.best = Math.min(row.best, place);
      }
    }
  }

  return {
    total,
    missed,
    rows: [...rows.values()]
      .sort((x, y) => y.count - x.count || x.best - y.best || x.order - y.order)
      .slice(0, MAX_REASON_ROWS)
      .map(r => ({
        name: groups.shown(r.gid), count: r.count, total, firstCount: r.firstCount, topThreeCount: r.topThreeCount,
        positionCount: r.positionCount, missedCount: r.missedCount,
      })),
  };
}

// ---- the owner's own checks ------------------------------------------------------------------------------------

/** The next-step sentence with no failed website check. */
export const NOTHING_TO_FIX = 'Nothing here needs fixing today. AI answers change over days to weeks, so check again later.';

/**
 * The one sentence about the owner's own website: how many of its checks failed (never `ai-named` or
 * `google-profile`), or that nothing needs fixing. '' on an agency report and on a printout. It never says that a
 * check explains a name, or that fixing one gets a business named.
 */
export function ownerChecksLine(grade, { agency = false } = {}) {
  if (agency) return '';
  const failed = scoredResults(grade).filter(r => r && r.result === 'fail' && !NOT_WEBSITE_CHECKS.has(r.id)).length;
  // Review 5 item C6: "Nothing here needs fixing" only when AI named the business in every answer and no check
  // failed. Otherwise, with no failed check, the line is left out.
  if (failed === 0) {
    const answers = answersOf(grade);
    return answers.length > 0 && answers.every(a => a && a.named === true) ? NOTHING_TO_FIX : '';
  }
  return failed === 1
    ? "What you can do: 1 check on your own website needs work. It's in the list further down this page."
    : `What you can do: ${failed} checks on your own website need work. They're in the list further down this page.`;
}
