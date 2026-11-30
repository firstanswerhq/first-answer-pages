/**
 * text-clean.js: one plain-text clean-up for names and short lines, shared by named competitors and the review kit
 * (final read review 4 item 10). Pure.
 *
 * Invisible format characters are removed (not made a space): the soft hyphen U+00AD, the Arabic letter mark U+061C,
 * zero-width and direction marks, the byte order mark, and tag characters U+E0000 to U+E007F. Control characters
 * (line breaks included) become a space.
 */

export const FORMAT_CHARS = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
export const CONTROL_CHARS = /\p{Cc}/gu;

/** Format characters removed, control characters made a space. Not trimmed, spaces not collapsed. */
export const plainText = s => String(s ?? '').replace(FORMAT_CHARS, '').replace(CONTROL_CHARS, ' ');
