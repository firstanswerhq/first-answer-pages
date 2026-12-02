/**
 * page-words.js: judge fixes part 2d item 3 (correcting part 1b item 6). When the check read the page the owner typed
 * (a franchise location page, never the root), OUR OWN sentences and labels say "your page" instead of "your home
 * page" or "the home page", so the owner isn't sent to change the national home page.
 *
 * This is applied only where each of our own sentences or labels is written, never over finished output. AI answers,
 * business names, the question asked, the owner's own words and anything inside a code box are never passed through it.
 */

/**
 * One of our own sentences or labels, worded for the page that was read.
 * @param {string} text our sentence ("We found no hours on your home page.")
 * @param {boolean} readPage true when a typed page (not the root) was read
 */
export function pageWords(text, readPage) {
  if (readPage !== true || typeof text !== 'string') return text;
  return text.replace(/\b(the|your) home page\b/giu, (_m, word) => (word[0] === word[0].toUpperCase() ? 'Your page' : 'your page'));
}

/** True when a Grade's input carries the display-only flag that a typed page was read (set by the report code). */
export const readPageOf = input => input?.readPage === true;
