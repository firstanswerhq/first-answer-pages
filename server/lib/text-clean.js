/**
 * text-clean.js: one plain-text clean-up for names and short lines, shared by named competitors, the "Who AI named"
 * table, the answers' name lists, the review kit, the health map's orb and the business label (final read review 4
 * item 10, review 5 items A1 and A7). Pure.
 *
 * Invisible format characters are removed (not made a space): the soft hyphen U+00AD, the Arabic letter mark U+061C,
 * the Mongolian vowel separator U+180E, zero-width and direction marks, U+2060 to U+206F, the byte order mark, the
 * interlinear annotation marks U+FFF9 to U+FFFB, and tag characters U+E0000 to U+E007F. Control characters (line
 * breaks included) become a space.
 */

export const FORMAT_CHARS = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/gu;
export const CONTROL_CHARS = /\p{Cc}/gu;

/** Format characters removed, control characters made a space. Not trimmed, spaces not collapsed. */
export const plainText = s => String(s ?? '').replace(FORMAT_CHARS, '').replace(CONTROL_CHARS, ' ');

/** A name as one plain line: `plainText`, line and paragraph separators made a space, spaces collapsed, trimmed. */
export const plainName = s => plainText(s).replace(/[\u2028\u2029]/gu, ' ').replace(/\s+/gu, ' ').trim();
