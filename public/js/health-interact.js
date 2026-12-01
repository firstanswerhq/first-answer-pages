// health-interact.js — canvas interactive drill-down for the health map.
const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const FAST = motion && motion.matches;
const COLORS = { good:'#4ADE80', partly:'#FBBF24', missing:'#F87171', not_checked:'#94A3B8', info:'#67E8F9' };
const BG_DARK = 'rgba(11,16,32,0.92)';

function extractModel(section) {
  const groups = section.querySelectorAll('.health-group[data-main-id]');
  if (!groups.length) return null;
  const mains = [];
  for (const g of groups) {
    const id = g.dataset.mainId;
    const statusCls = [...g.classList].find(c => c.startsWith('health-') && c !== 'health-group');
    const status = statusCls ? statusCls.replace('health-', '') : 'not_checked';
    const h3 = g.querySelector('h3');
    const nameEl = h3 ? h3.querySelector('.health-group-name') : null;
    const statusEl = h3 ? h3.querySelector('.health-status') : null;
    const name = nameEl ? nameEl.textContent.replace(/:$/, '').trim() : id;
    const label = statusEl ? statusEl.textContent.trim() : '';
    const subs = [];
    for (const row of g.querySelectorAll('.health-row[data-drill-sub]')) {
      const subName = row.dataset.drillSub;
      const subStatusCls = [...row.classList].find(c => c.startsWith('health-') && c !== 'health-row');
      const subStatus = subStatusCls ? subStatusCls.replace('health-', '') : 'not_checked';
      const subLabel = row.querySelector('.health-status');
      const panel = row.querySelector('.health-drill-panel');
      subs.push({
        name: subName,
        status: subStatus,
        label: subLabel ? subLabel.textContent.trim() : '',
        panelHtml: panel ? panel.innerHTML : '',
      });
    }
    mains.push({ id, name, status, label, subs });
  }
  return { mains };
}

function polar(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

// Ship item 3: the canvas uses the geometry of the drawing that is on screen (server/lib/health-map.js MAP_SIZES:
// the wide drawing is 1000 units with nodes at 280; the phone drawing shows 700 units from 150 with nodes at 253), so
// its circles sit exactly on the drawing's circles and never over their words.
const GEOMETRY = {
  full: { view: 1000, off: 0, rMain: 280, rNode: 86, inward: false },
  phone: { view: 700, off: 150, rMain: 253, rNode: 96, inward: true },
};
const MID = 500;

function nodePositions(mains, w, h, kind = 'full') {
  const g = GEOMETRY[kind] || GEOMETRY.full;
  const scale = Math.min(w, h) / g.view;
  // The drawing keeps its shape and sits in the middle of the box (xMidYMid meet).
  const ox = (w - g.view * scale) / 2;
  const oy = (h - g.view * scale) / 2;
  const cx = ox + (MID - g.off) * scale;
  const cy = oy + (MID - g.off) * scale;
  const rMain = g.rMain * scale;
  const rNode = g.rNode * scale;
  const rSub = 18 * scale;
  const n = mains.length;
  const nodes = [];
  for (let i = 0; i < n; i++) {
    const deg = -90 + (i * 360) / n;
    const [x, y] = polar(cx, cy, rMain, deg);
    // On the phone drawing there is no room outside the circles, so the small dots open toward the middle.
    const ringDeg = g.inward ? deg + 180 : deg;
    const subs = mains[i].subs;
    const spread = subs.length > 1 ? Math.min(150, 9 * (subs.length - 1)) : 0;
    const subNodes = [];
    for (let k = 0; k < subs.length; k++) {
      const a = subs.length > 1 ? ringDeg - spread / 2 + (k * spread) / (subs.length - 1) : ringDeg;
      const [sx, sy] = polar(x, y, ringRadius(rNode, rSub, scale, 1), a);
      subNodes.push({ x: sx, y: sy, r: rSub, angle: a, ...subs[k] });
    }
    nodes.push({ x, y, r: rNode, deg, ringDeg, subNodes, ...mains[i] });
  }
  return { nodes, cx, cy, scale, rMain, rNode };
}

/**
 * Ship item 3: how far the small dots sit from a circle's middle. Always past the circle, its pulse (6%) and its three
 * glow rings (8 units each), plus the dot itself, so a dot never covers the circle's name or state.
 */
function ringRadius(rNode, rSub, scale, t) {
  const clear = rNode * 1.06 + 3 * 8 * scale + rSub + 4 * scale;
  return Math.max((100 + 50 * t) * scale, clear);
}

function initInteract() {
  const section = document.querySelector('.health');
  if (!section) return;
  if (section.dataset.interactStarted === '1') return;

  const model = extractModel(section);
  if (!model || model.mains.length === 0) return;

  const artHost = section.querySelector('.health-art');
  if (!artHost) return;

  section.dataset.interactStarted = '1';

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:2;pointer-events:auto;cursor:pointer;';
  artHost.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const panelOverlay = document.createElement('div');
  panelOverlay.className = 'interact-panel';
  panelOverlay.hidden = true;
  panelOverlay.setAttribute('role', 'dialog');
  panelOverlay.setAttribute('aria-label', 'Health check details');
  panelOverlay.setAttribute('tabindex', '-1');
  artHost.parentNode.appendChild(panelOverlay);

  let activeMain = null;
  let activeSub = null;
  let animT = 0;
  let targetT = 0;
  let subAnimT = 0;
  let subTargetT = 0;
  let frameId = null;
  let lastTime = 0;
  let pulseAngle = 0;
  let subOrbitAngle = 0;
  let cachedLayout = null;
  let cachedW = 0;
  let cachedH = 0;
  let cachedKind = '';

  /** Which drawing is on screen: the phone drawing when it is shown, else the wide one (ship item 3). */
  function drawingKind() {
    const phone = artHost.querySelector('.health-svg-phone');
    return phone && window.getComputedStyle(phone).display !== 'none' ? 'phone' : 'full';
  }

  function layoutFor(w, h) {
    const kind = drawingKind();
    if (!cachedLayout || w !== cachedW || h !== cachedH || kind !== cachedKind) {
      cachedLayout = nodePositions(model.mains, w, h, kind);
      cachedW = w;
      cachedH = h;
      cachedKind = kind;
    }
    return cachedLayout;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = artHost.getBoundingClientRect();
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, dpr };
  }

  function draw(now) {
    frameId = requestAnimationFrame(draw);
    if (now - lastTime < 66) return; // 15fps cap (easy on slower machines)
    lastTime = now;

    const { w, h, dpr } = resize();
    ctx.clearRect(0, 0, w, h);

    const dt = FAST ? 1 : 0.08;
    if (animT < targetT) animT = Math.min(animT + dt, targetT);
    else if (animT > targetT) animT = Math.max(animT - dt, targetT);
    if (subAnimT < subTargetT) subAnimT = Math.min(subAnimT + dt * 0.7, subTargetT);
    else if (subAnimT > targetT) subAnimT = Math.max(subAnimT - dt, 0);
    pulseAngle += 0.04;
    subOrbitAngle += 0.012;

    if (animT < 0.01 && targetT === 0) return;
    const layout = layoutFor(w, h);
    const { nodes, scale } = layout;

    for (const node of nodes) {
      const isActive = activeMain && node.id === activeMain.id;
      if (animT > 0 && !isActive) {
        const alpha = 0.15 * animT;
        ctx.save();
        ctx.globalAlpha = alpha;
        drawNodeCircle(ctx, node, scale, false);
        ctx.restore();
      }

      if (isActive && animT > 0) {
        ctx.save();
        drawActiveNode(ctx, node, scale, animT);
        if (subAnimT > 0) {
          drawSubNodes(ctx, node, scale, subAnimT);
        }
        ctx.restore();
      }
    }

    // If nothing is active but animT is decaying, draw the idle highlight hints
    if (!activeMain && animT < 0.01) {
      // Subtle glow hints on hover-able nodes
    }
  }

  function drawNodeCircle(ctx, node, scale, active) {
    const color = COLORS[node.status] || COLORS.not_checked;
    ctx.beginPath();
    ctx.arc(node.x, node.y, Math.max(0, node.r), 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * scale;
    ctx.stroke();
    // Ship item 3: no second name here; the drawing under the canvas already shows it.
  }

  function drawActiveNode(ctx, node, scale, t) {
    const color = COLORS[node.status] || COLORS.not_checked;
    const pulse = 1 + 0.06 * Math.sin(pulseAngle) * t;
    const r = node.r * pulse;

    for (let i = 3; i > 0; i--) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, Math.max(0, r + i * 8 * scale * t), 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.08 * t * (4 - i) / 3;
      ctx.lineWidth = 3 * scale;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(node.x, node.y, Math.max(0, r), 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * scale * t;
    ctx.stroke();

    // Ship item 3: the open circle's name and state are drawn ONCE, by the drawing under the canvas. The canvas draws
    // only the ring around it, never a dark fill or a second (smaller) name and state over the drawing's words.
  }

  function drawSubNodes(ctx, node, scale, t) {
    const subs = node.subNodes;
    if (!subs || !subs.length) return;

    const spread = subs.length > 1 ? Math.min(150, 9 * (subs.length - 1)) : 0;
    // Ship item 3: the ring always sits clear of the circle and its words, and opens toward the middle on a phone.
    const rOrbit = ringRadius(node.r, subs[0].r, scale, t);
    const ringDeg = typeof node.ringDeg === 'number' ? node.ringDeg : node.deg;

    for (let k = 0; k < subs.length; k++) {
      const sub = subs[k];
      const baseAngle = subs.length > 1
        ? ringDeg - spread / 2 + (k * spread) / (subs.length - 1)
        : ringDeg;
      const angle = baseAngle + Math.sin(subOrbitAngle + k * 0.7) * 3;
      const [sx, sy] = polar(node.x, node.y, rOrbit, angle);
      sub._drawX = sx;
      sub._drawY = sy;
      sub._drawR = sub.r * t;

      const color = COLORS[sub.status] || COLORS.not_checked;
      const isActiveSub = activeSub && activeSub.name === sub.name;

      ctx.beginPath();
      const [lx1, ly1] = polar(node.x, node.y, node.r + 4 * scale, angle);
      const [lx2, ly2] = polar(node.x, node.y, rOrbit - sub.r * t - 2, angle);
      ctx.moveTo(lx1, ly1);
      ctx.lineTo(lx2, ly2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.3 * t;
      ctx.lineWidth = 1.5 * scale;
      ctx.setLineDash([4 * scale, 4 * scale]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const subPulse = isActiveSub ? 1 + 0.08 * Math.sin(pulseAngle * 1.5) : 1;
      const sr = sub.r * t * subPulse;

      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(0, sr + 4 * scale), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = (isActiveSub ? 0.2 : 0.08) * t;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(0, sr), 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = (isActiveSub ? 2.5 : 1.5) * scale;
      if (isActiveSub) {
        ctx.lineWidth = 3 * scale;
      }
      ctx.stroke();

      ctx.beginPath();
      // Ship item 2: on the first frame `sr` is about 0, and a negative radius makes arc() throw.
      ctx.arc(sx, sy, Math.max(0, sr - 1), 0, Math.PI * 2);
      ctx.fillStyle = BG_DARK;
      ctx.globalAlpha = 0.8 * t;
      ctx.fill();
      ctx.globalAlpha = 1;
      const symbols = { good: '✓', partly: '!', missing: '✕', not_checked: '?', info: 'i' };
      ctx.fillStyle = color;
      ctx.font = `bold ${Math.round(12 * scale * t)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(symbols[sub.status] || '?', sx, sy);
    }
  }

  function getNodeAt(px, py) {
    const { w, h } = resize();
    layoutFor(w, h);
    for (const node of cachedLayout.nodes) {
      const dx = px - node.x, dy = py - node.y;
      if (dx * dx + dy * dy <= node.r * node.r) return { type: 'main', node };
    }
    if (activeMain) {
      const mn = cachedLayout.nodes.find(n => n.id === activeMain.id);
      if (mn && mn.subNodes) for (const sub of mn.subNodes) {
        if (sub._drawX === undefined) continue;
        const dx = px - sub._drawX, dy = py - sub._drawY, r = sub._drawR || sub.r;
        if (dx * dx + dy * dy <= (r + 10) * (r + 10)) return { type: 'sub', node: sub, mainNode: mn };
      }
    }
    return null;
  }

  function showPanel(sub) {
    if (!sub.panelHtml) return;
    activeSub = sub;
    panelOverlay.innerHTML = `<div class="interact-panel-inner">
      <button type="button" class="interact-panel-close" aria-label="Close">×</button>
      <h4 class="interact-panel-title"><span class="interact-dot interact-dot-${sub.status}"></span>${escapeText(sub.name)}</h4>
      <p class="interact-panel-label">${escapeText(sub.label)}</p>
      <div class="interact-panel-body">${sub.panelHtml}</div>
    </div>`;
    panelOverlay.hidden = false;
    panelOverlay.focus();

    const closeBtn = panelOverlay.querySelector('.interact-panel-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        hidePanel();
      });
    }
  }

  function hidePanel() {
    activeSub = null;
    panelOverlay.hidden = true;
  }

  function escapeText(s) { const d = document.createElement('span'); d.appendChild(document.createTextNode(s)); return d.innerHTML; }

  function activate(mainNode) {
    if (activeMain && activeMain.id === mainNode.id) {
      deactivate();
      return;
    }
    activeMain = mainNode;
    activeSub = null;
    hidePanel();
    targetT = 1;
    subTargetT = 1;
    section.classList.add('health-paused', 'health-drilled');

    const htmlGroup = section.querySelector(`.health-group[data-main-id="${mainNode.id}"]`);
    if (htmlGroup) {
      for (const g of section.querySelectorAll('.health-group[data-main-id]')) {
        if (g === htmlGroup) {
          g.classList.add('drill-expanded');
          g.setAttribute('aria-expanded', 'true');
        } else {
          g.classList.add('drill-faded');
        }
      }
    }
  }

  function deactivate() {
    activeMain = null;
    activeSub = null;
    targetT = 0;
    subTargetT = 0;
    hidePanel();
    section.classList.remove('health-paused', 'health-drilled');
    for (const g of section.querySelectorAll('.health-group[data-main-id]')) {
      g.classList.remove('drill-expanded', 'drill-faded');
      g.removeAttribute('aria-expanded');
    }
  }

  function canvasXY(e) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return [(e.clientX - rect.left) * dpr, (e.clientY - rect.top) * dpr];
  }

  canvas.addEventListener('click', (e) => {
    const [px, py] = canvasXY(e);
    const hit = getNodeAt(px, py);
    if (!hit) { if (activeMain) deactivate(); return; }
    e.preventDefault(); e.stopPropagation();
    if (hit.type === 'main') activate(hit.node);
    else if (hit.type === 'sub') showPanel(hit.node);
  });
  canvas.addEventListener('mousemove', (e) => {
    const [px, py] = canvasXY(e);
    canvas.style.cursor = getNodeAt(px, py) ? 'pointer' : 'default';
  });
  for (const link of artHost.querySelectorAll('.health-node-link')) {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const b = link.closest('[data-main]');
      if (b) { const m = model.mains.find(x => x.id === b.dataset.main); if (m) activate(m); }
    });
  }
  section.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (activeSub) { hidePanel(); e.stopPropagation(); } else if (activeMain) { deactivate(); e.stopPropagation(); } }
  });
  panelOverlay.addEventListener('click', (e) => { if (e.target === panelOverlay) hidePanel(); });

  if (!FAST) {
    if (window.IntersectionObserver) {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); frameId = requestAnimationFrame(draw); } });
      io.observe(section);
    } else { frameId = requestAnimationFrame(draw); }
  }
}

// Init on load, reinit on DOM changes.
initInteract();
if (window.MutationObserver) {
  new MutationObserver(() => {
    if (!document.querySelector('.health[data-interact-started="1"]')) {
      initInteract();
    }
  }).observe(document.body, { childList: true, subtree: true });
}
