/**
 * answer-rows.js: the businesses listed under one AI answer (judge fixes part 2 item D, part 2c item 5), the one source
 * for every sentence that counts them ("It listed 5 businesses", "It named these 4 businesses"), the rows printed under
 * it, "Every answer", the printout, the CSV and the Checking page's step line. Pure: nothing is fetched, stored or
 * logged. Kept apart from grade-html.js so the grader can count the same way without importing the page code.
 */

import { listName, isOwnerName, mergeKey } from './competitor-name.js';
import { createNameGroups, isStreetAddress } from './answer-names.js';
import { listedNames, splitLists } from './name-match.js';
import { plainName } from './text-clean.js';
import { answersOf, spellingFor } from './agency-report.js';

/**
 * The main ranked list of a named answer, read from the answer text, with the business in it, and the names
 * from separate later lists ("Other names to check:"). Null when the business cannot be found in the text
 * (an empty or cut answer, or a spelling only the second look matched): the stored numbers are used then.
 * The count and the numbered rows come from this one list. When the second look dropped some names, only
 * the names it kept (and the business) are shown.
 */
function mainList(a, input) {
  if (!a.named || !Number.isInteger(a.position)) return null;
  try {
    const { main, also } = splitLists(String(a.answer ?? ''), {
      name: input?.name, city: input?.city, state: input?.state, service: input?.service, website: input?.website,
    });
    const at = main.findIndex(e => e.own);
    if (at === -1) return null;
    const kept = a.nameCheck?.dropped > 0 ? new Set(Array.isArray(a.competitors) ? a.competitors : []) : null;
    const ok = e => !kept || kept.has(e.name ?? e);
    const rows = main.filter(e => e.own || ok(e));
    return { rows, position: rows.findIndex(e => e.own) + 1, also: also.filter(n => ok(n)) };
  } catch {
    return null;
  }
}

/** The business's name as the AI wrote it in the answer, or the name the owner typed. */
export function nameAsWritten(a, input) {
  const typed = String(input?.name ?? '');
  try {
    const listed = listedNames(String(a.answer ?? ''), input);
    const mine = listed[a.position - 1];
    if (mine && mine.own && mine.name) return mine.name;
    const any = listed.find(e => e.own);
    if (any && any.name) return any.name;
  } catch {
    // fall back to the typed name
  }
  return typed;
}

/**
 * Judge fixes part 2 item D: the businesses listed under one answer. After items A to C: the owner's own names are one
 * row, at the place of the first of them; a near-misspelling or a shorter form of the owner's name is never another
 * business; a street address is left out; two spellings of one business are one row (the first one used), and the
 * places after it move up. Part 2c item 5: a named answer whose list can't be read from its text puts the business at
 * its stored place among the stored names before the same rules run.
 * @returns {{ ranked: boolean, rows: Array<{ own: boolean, name: string }>, position: number, also: string[] }}
 *   `ranked` when the rows are a ranked list with the business in it; `position` is 1-based, or 0.
 */
export function answerRows(a0, input, { notNamed = false } = {}) {
  // Part 2d item 2: the report's one spelling per business (set by `rememberSpellings`), else the name as listed.
  const spell = SPELLINGS.get(a0) ?? (n => n);
  const a = notNamed ? { ...a0, named: false } : a0;
  const owner = String(input?.name ?? '');
  // Part 2d item 1: the same service, city, state and website as the answer reader.
  const ctx = { city: input?.city, state: input?.state, service: input?.service, website: input?.website };
  const groups = createNameGroups(ctx);
  const seen = new Set();
  // One listed name for another business, or '' when it is not one (or a second spelling of one already listed).
  const other = raw => {
    if (typeof raw !== 'string') return '';
    if (owner.trim() !== '' && isOwnerName(raw, owner, ctx)) return '';
    if (isStreetAddress(raw, ctx)) return '';
    const name = listName(raw);
    if (!name) return '';
    const gid = groups.add(name, mergeKey(name));
    if (seen.has(gid)) return '';
    seen.add(gid);
    return spell(name);
  };
  const lists = mainList(a, input);
  if (lists) {
    const rows = [];
    let ownShown = false;
    for (const e of lists.rows) {
      if (e.own) {
        if (ownShown) continue;
        ownShown = true;
        const name = plainName(e.name);
        if (name) rows.push({ own: true, name });
        continue;
      }
      const name = other(e.name);
      if (name) rows.push({ own: false, name });
    }
    const also = lists.also.map(other).filter(Boolean).slice(0, 5);
    return { ranked: true, rows, position: rows.findIndex(r => r.own) + 1, also };
  }
  const stored = Array.isArray(a?.competitors) ? a.competitors : [];
  // Part 2c item 5: the number is the rows printed, the business's place is its place among them, and the CSV has the
  // same order.
  if (a?.named === true && Number.isInteger(a.position) && a.position >= 1) {
    const at = Math.min(a.position - 1, stored.length);
    const rows = [];
    stored.forEach((raw, i) => {
      if (i === at) rows.push(null);
      const name = other(raw);
      if (name) rows.push({ own: false, name });
    });
    if (at >= stored.length) rows.push(null);
    const ownName = plainName(nameAsWritten(a, input)) || plainName(owner) || owner;
    const list = rows.map(r => r ?? { own: true, name: ownName });
    return { ranked: true, rows: list, position: list.findIndex(r => r.own) + 1, also: [] };
  }
  const rows = stored.map(other).filter(Boolean).map(name => ({ own: false, name }));
  return { ranked: false, rows, position: 0, also: [] };
}

/** Part 2d item 2: answer entry -> the spelling function of the report it is shown on. */
const SPELLINGS = new WeakMap();

/**
 * Part 2d item 2: one business, one spelling on a report. Every answer of the Grade shows each other business under
 * the spelling "Who AI named" shows (the most used; ties: the longer). Call once before a report, printout or CSV is
 * built; nothing is stored.
 */
export function rememberSpellings(grade) {
  const answers = answersOf(grade);
  if (answers.length === 0) return;
  const spell = spellingFor(grade);
  for (const a of answers) SPELLINGS.set(a, spell);
}

/**
 * Part 2c item 5: how many businesses an answer listed, the same number the report prints under it: the rows it shows
 * (with the business in its place when it was named).
 */
export function listedCount(a, input) {
  try {
    return answerRows(a, input).rows.length;
  } catch {
    return Number.isInteger(a?.total) ? a.total : 0;
  }
}
