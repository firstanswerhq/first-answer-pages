/**
 * Judge fixes part 4 (2026-12-03): the tap position on the health map, the desktop hint, the About page's ask count,
 * and the map pop-up without a "Back" button.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { layerRatio, tapToLayer, withoutBack } from '../public/js/health-tap.js';
import { CLICK_HINT, TAP_HINT } from '../server/lib/health-map.js';
import { aboutPage } from '../server/lib/grade-html.js';

const RATIOS = [1, 1.5, 2, 2.625, 3, 4];

test('part 4 item 1: the middle of the layer maps to the middle of the layer at every ratio', () => {
  const rect = { left: 10, top: 40, width: 390, height: 390 };
  for (const dpr of RATIOS) {
    const ratio = layerRatio(dpr);
    const layerW = Math.round(rect.width * ratio);
    const layerH = Math.round(rect.height * ratio);
    const [x, y] = tapToLayer(rect.left + rect.width / 2, rect.top + rect.height / 2, rect, dpr);
    assert.ok(Math.abs(x - layerW / 2) <= 0.5, `x at ratio ${dpr}`);
    assert.ok(Math.abs(y - layerH / 2) <= 0.5, `y at ratio ${dpr}`);
  }
});

test('part 4 item 1: the layer ratio is never above 2 and a bad value gives 1', () => {
  assert.equal(layerRatio(3), 2);
  assert.equal(layerRatio(4), 2);
  assert.equal(layerRatio(1.5), 1.5);
  assert.equal(layerRatio(undefined), 1);
  assert.equal(layerRatio(0), 1);
});

test('part 4 item 1: health-interact.js uses the shared ratio and stays under 16,000 characters', async () => {
  const src = await fs.readFile(fileURLToPath(new URL('../public/js/health-interact.js', import.meta.url)), 'utf8');
  assert.ok(src.length < 16000, `size ${src.length}`);
  assert.match(src, /from '\.\/health-tap\.js'/);
  assert.match(src, /layerRatio\(window\.devicePixelRatio\)/);
  assert.match(src, /tapToLayer\(/);
});

test('part 4 item 2: the desktop hint says "Tap", like the phone hint', () => {
  assert.equal(CLICK_HINT, 'Tap a circle to see its checks.');
  assert.equal(CLICK_HINT, TAP_HINT);
});

test('part 4 item 3: the About page says the first question is asked once with 1 ask', () => {
  for (const html of [aboutPage(), aboutPage({ mainAsks: 1 })]) {
    assert.ok(html.includes('We ask Claude up to 3 questions, each one once.'));
    assert.equal(html.includes('up to 3 times'), false);
  }
});

test('part 4 item 3: with more asks the About page says how many times', () => {
  assert.ok(aboutPage({ mainAsks: 3 }).includes('We ask the first question up to 3 times, because AI answers change.'));
  assert.ok(aboutPage({ mainAsks: 2 }).includes('We ask the first question up to 2 times, because AI answers change.'));
});

test('part 4 item 4: the map pop-up drops the "Back" button and keeps the rest', () => {
  const panel = '<p class="drill-status">Good</p><button type="button" class="drill-back" aria-label="Back">← Back</button>';
  const out = withoutBack(panel);
  assert.equal(out.includes('Back'), false);
  assert.ok(out.includes('<p class="drill-status">Good</p>'));
});

test('part 4 item 4: the pop-up in health-interact.js is built from the panel without its Back button', async () => {
  const src = await fs.readFile(fileURLToPath(new URL('../public/js/health-interact.js', import.meta.url)), 'utf8');
  assert.match(src, /\$\{withoutBack\(sub\.panelHtml\)\}/);
});
