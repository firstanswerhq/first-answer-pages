// health-tap.js: pure helpers for health-interact.js (tap position and the pop-up body), kept apart so tests can import them.

/** The most device pixels per CSS pixel the drawing layer is sized with. */
export const MAX_LAYER_RATIO = 2;

/** The ratio used for the layer's size AND for mapping a tap onto it. */
export function layerRatio(devicePixelRatio) {
  const r = Number(devicePixelRatio);
  return Math.min(Number.isFinite(r) && r > 0 ? r : 1, MAX_LAYER_RATIO);
}

/** A pointer position (CSS pixels) to a position on the layer, using the layer's own ratio. */
export function tapToLayer(clientX, clientY, rect, devicePixelRatio) {
  const ratio = layerRatio(devicePixelRatio);
  return [(clientX - rect.left) * ratio, (clientY - rect.top) * ratio];
}

/** The pop-up has its own close button, Escape and a tap outside, so the list panel's "Back" button is dropped. */
export function withoutBack(html) {
  return String(html ?? '').replace(/<button\b[^>]*\bclass="drill-back"[^>]*>[\s\S]*?<\/button>/g, '');
}

/**
 * After a tap opens a group: how to bring it into view. `top` and `bottom` are the group's edges and `winH` the window
 * height, all in CSS pixels from the top of the window. Returns 'smooth', 'jump' (reduced motion) or 'none' (top already visible).
 */
export function scrollMode(top, bottom, winH, reduced) {
  if (top >= 0 && top < 0.6 * winH) return 'none';
  return reduced ? 'jump' : 'smooth';
}
