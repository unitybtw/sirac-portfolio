// The black hole's pull on the page itself. Headings, text, buttons, pictures
// and the fight's own marks near an open black hole spiral in, stretch toward
// it (spaghettification) and fade as they cross the edge; when it collapses
// they spring back to where they were. Purely visual: the knight's lines are
// frozen while this runs (see `pulling()`), so nobody falls through the page.

const PICK = [
  'main h1', 'main h2', 'main h3', 'main p', 'main li', 'main a', 'main button', 'main img', 'main canvas',
  'main input', 'main textarea', 'main label', 'main dt', 'main dd', 'main figure', 'main .tag',
  'footer h2', 'footer p', 'footer a', 'footer button', 'footer canvas', '.dmg-mark',
].join(', ');
const NEVER = '.fight-hud, .runner, .bh-fx, .fight-pad, .site-header, header';

const pulled = new Map(); // el -> { home: page-space centre }
// el -> its own inline styles from before the first pull; kept until it has fully
// sprung back, so a second pull while it is still moving cannot mistake our styles for its own
const origin = new Map();
let candidates = [];
let scannedAt = 0;
let releaseUntil = 0;

// Leaves only: never an element inside another one that is pulled too, or the
// transforms would stack and fling it twice as far.
function scan(holes) {
  const sx = window.scrollX;
  const sy = window.scrollY;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const picked = new Set();
  const out = [];
  for (const el of document.querySelectorAll(PICK)) {
    if (el.closest(NEVER)) continue;
    let up = el.parentElement;
    let nested = false;
    while (up && up !== document.body) {
      if (picked.has(up)) { nested = true; break; }
      up = up.parentElement;
    }
    if (nested) continue;
    const known = pulled.get(el);
    let cx;
    let cy;
    if (known) {
      cx = known.home.x - sx;
      cy = known.home.y - sy;
    } else {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < -200 || r.top > vh + 200 || r.right < -200 || r.left > vw + 200) continue;
      if (r.width * r.height > vw * vh * 0.3) continue; // whole sections stay put
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    }
    if (!holes.some((h) => Math.hypot(cx - h.cx, cy - h.cy) < h.reach)) continue;
    picked.add(el);
    out.push({ el, home: { x: cx + sx, y: cy + sy } });
    if (out.length >= 90) break;
  }
  return out;
}

function grab(el, home) {
  const s = el.style;
  if (!origin.has(el)) {
    origin.set(el, { transform: s.transform, transition: s.transition, opacity: s.opacity, transformOrigin: s.transformOrigin, willChange: s.willChange });
  }
  pulled.set(el, { home });
  s.transition = 'none';
  s.transformOrigin = '50% 50%';
  s.willChange = 'transform, opacity';
}

function letGo(el, now) {
  if (!pulled.has(el)) return;
  pulled.delete(el);
  const o = origin.get(el);
  const s = el.style;
  // a springy return, as if the page snaps back into shape
  s.transition = 'transform 0.85s cubic-bezier(.17,1.55,.4,1), opacity 0.45s ease';
  s.transform = o.transform;
  s.opacity = o.opacity;
  releaseUntil = Math.max(releaseUntil, now + 900);
  window.setTimeout(() => {
    if (pulled.has(el)) return; // pulled again meanwhile: the next release restores it
    s.transition = o.transition;
    s.transformOrigin = o.transformOrigin;
    s.willChange = o.willChange;
    origin.delete(el);
  }, 900);
}

/**
 * holes: [{ cx, cy (viewport px), reach (px), strength (0..1+), spin (+1 / -1) }]
 * Call every frame while black holes are open; call with [] to let everything go.
 */
export function pullPage(holes, now = performance.now()) {
  const live = holes.filter((h) => h.strength > 0.001);
  if (!live.length) {
    if (pulled.size) [...pulled.keys()].forEach((el) => letGo(el, now));
    return;
  }
  if (now > scannedAt) {
    scannedAt = now + 220;
    candidates = scan(live);
    const keep = new Set(candidates.map((c) => c.el));
    [...pulled.keys()].forEach((el) => { if (!keep.has(el) || !el.isConnected) letGo(el, now); });
    for (const c of candidates) if (!pulled.has(c.el)) grab(c.el, c.home);
  }
  const sx = window.scrollX;
  const sy = window.scrollY;
  pulled.forEach((p, el) => {
    let x = p.home.x - sx;
    let y = p.home.y - sy;
    let stretch = 0;
    let swallow = 0;
    let axis = 0;
    let twist = 0;
    for (const h of live) {
      const dx = x - h.cx;
      const dy = y - h.cy;
      const d = Math.hypot(dx, dy);
      if (d >= h.reach || d < 0.5) continue;
      const f = Math.min(1.2, h.strength * (1 - d / h.reach) ** 1.5);
      // spiral in: swing around the hole and fall toward it
      const ang = h.spin * 1.1 * f * f;
      const keep = 1 - Math.min(0.92, f * 0.95);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      x = h.cx + (dx * c - dy * s) * keep;
      y = h.cy + (dx * s + dy * c) * keep;
      stretch = Math.max(stretch, f);
      swallow = Math.max(swallow, f);
      axis = Math.atan2(y - h.cy, x - h.cx);
      twist += ang * 0.6;
    }
    const tx = x - (p.home.x - sx);
    const ty = y - (p.home.y - sy);
    const along = 1 + 0.9 * stretch; // stretched toward the hole
    const across = Math.max(0.15, 1 - 0.65 * stretch); // squeezed around it
    const shrink = 1 - 0.55 * stretch * stretch;
    el.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) rotate(${axis.toFixed(3)}rad) scale(${(along * shrink).toFixed(3)}, ${(across * shrink).toFixed(3)}) rotate(${(-axis + twist).toFixed(3)}rad)`;
    el.style.opacity = String(Math.max(0, 1 - Math.max(0, swallow - 0.55) * 2.2).toFixed(3));
  });
}

// The fight's own pixel marks that fell into the hole are gone for good.
export function swallowMarks(cx, cy, radius) {
  document.querySelectorAll('.dmg-mark').forEach((m) => {
    const p = pulled.get(m);
    const x = (p ? p.home.x : m._x) - window.scrollX;
    const y = (p ? p.home.y : m._y) - window.scrollY;
    if (Math.hypot(x - cx, y - cy) < radius) {
      pulled.delete(m);
      origin.delete(m);
      m.remove();
    }
  });
}

// True while the page is bent by a black hole or still springing back.
export const pulling = (now = performance.now()) => pulled.size > 0 || now < releaseUntil;

export function releaseAll() {
  const now = performance.now();
  [...pulled.keys()].forEach((el) => letGo(el, now));
}
