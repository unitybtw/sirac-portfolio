// The black hole eats the page. When one opens, a front sweeps out from it
// across the screen. Every piece of the page it reaches (text, pictures,
// buttons, the rules between sections, the fight's own marks) tears loose and
// spirals in, stretching toward the hole and shrinking as it falls. Behind the
// front the page itself is gone and deep space shows through (drawn by
// blackHoleFx). Nothing comes back out: the page stays eaten for the rest of
// the fight, and only when the fight is over does it fade back in, piece by
// piece, where it was. The fight's marks never come back.
//
// Pieces are moved frame by frame from here, so the motion stays in step with
// the hole. Lines, boxes and backgrounds that belong to a container (and so
// cannot move without moving everything in it) are copied into stand-ins that
// fall in its place while the container itself is left bare.

const ROOTS = 'header, main, footer';
const NEVER = '.fight-hud, .runner, .bh-fx, .bh-space, .fight-pad, .skip-link, .damage-layer, .bh-ghosts';
const ATOMIC = new Set(['IMG', 'SVG', 'CANVAS', 'VIDEO', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'HR', 'PICTURE', 'IFRAME']);
const MAX_PIECES = 480;
export const FRONT_MS = 1900; // how long the front takes to cross the whole screen
const BACK_MS = 1300; // how long the page takes to fade back in after the fight

const holes = new Map(); // id -> hole
const pieces = new Map(); // el -> piece
const hollow = new Map(); // container -> { left: stand-ins still out, prev attribute }
const bigFills = []; // { el, color }: large backgrounds the space must paint until eaten
const decorated = new Set(); // containers already copied into stand-ins
let ghostLayer = null;
let pageBg = [1, 1, 1];
let returning = 0; // when the page started to come back, or 0
let returnTimer = 0;

const clear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
const rgb = (c) => {
  const m = c.match(/[\d.]+/g);
  return m ? [m[0] / 255, m[1] / 255, m[2] / 255] : [1, 1, 1];
};

function hasOwnText(el) {
  for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
  return false;
}

const fixedRoot = (el) => {
  for (let up = el; up && up !== document.body; up = up.parentElement) {
    const pos = getComputedStyle(up).position;
    if (pos === 'fixed' || pos === 'sticky') return true;
  }
  return false;
};

function ghosts() {
  if (!ghostLayer || !ghostLayer.isConnected) {
    ghostLayer = document.createElement('div');
    ghostLayer.className = 'bh-ghosts';
    ghostLayer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ghostLayer);
  }
  return ghostLayer;
}

// A stand-in for a container's own look: its box, or one of its lines.
function standIn(rect, style, line) {
  const g = document.createElement('div');
  g.className = line ? 'bh-ghost bh-line' : 'bh-ghost';
  const s = g.style;
  s.left = `${rect.left + window.scrollX}px`;
  s.top = `${rect.top + window.scrollY}px`;
  s.width = `${rect.width}px`;
  s.height = `${rect.height}px`;
  Object.assign(s, style);
  ghosts().appendChild(g);
  return g;
}

function hollowOut(el, token) {
  const h = hollow.get(el) || { left: 0, prev: el.getAttribute('data-bh-hollow'), tokens: new Set() };
  h.tokens.add(token);
  h.left++;
  hollow.set(el, h);
  el.setAttribute('data-bh-hollow', [...h.tokens].join(' '));
}

function refill(el) {
  const h = hollow.get(el);
  if (!h) return;
  if (--h.left > 0) return;
  hollow.delete(el);
  if (h.prev == null) el.removeAttribute('data-bh-hollow');
  else el.setAttribute('data-bh-hollow', h.prev);
}

// The pieces the page breaks into: the smallest things that look like one
// thing (a paragraph, a picture, a button), never one inside another, plus
// stand-ins for what containers draw themselves.
function pick() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 220;
  const out = [];
  const taken = new Set();
  const holders = new Set();
  for (const el of pieces.keys()) for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) holders.add(up);
  const inside = (el) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (taken.has(up) || pieces.has(up)) return true;
    return false;
  };
  const onScreen = (r) => r.width * r.height >= 3 && r.bottom > -margin && r.top < vh + margin && r.right > -margin && r.left < vw + margin;

  const decorate = (el, cs, r) => {
    if (decorated.has(el) || cs.visibility !== 'visible' || +cs.opacity === 0 || r.width * r.height < 3 || fixedRoot(el)) return;
    decorated.add(el);
    const big = r.width * r.height > vw * vh * 0.45;
    const bg = !clear(cs.backgroundColor);
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((sd) => parseFloat(cs[`border${sd}Width`]) > 0 && cs[`border${sd}Style`] !== 'none' && !clear(cs[`border${sd}Color`]));
    if (onScreen(r) && (bg || sides.length)) {
      if (big) {
        // too big to fall as one: its background stays painted by the space until the front passes, its lines fall
        if (bg && !bigFills.some((f) => f.el === el)) bigFills.push({ el, color: rgb(cs.backgroundColor) });
        for (const sd of sides) {
          const w = parseFloat(cs[`border${sd}Width`]);
          const lr = sd === 'Top' ? { left: r.left, top: r.top, width: r.width, height: w }
            : sd === 'Bottom' ? { left: r.left, top: r.bottom - w, width: r.width, height: w }
              : sd === 'Left' ? { left: r.left, top: r.top, width: w, height: r.height }
                : { left: r.right - w, top: r.top, width: w, height: r.height };
          const g = standIn(lr, { backgroundColor: cs[`border${sd}Color`] }, true);
          hollowOut(el, 'edge');
          out.push({ el: g, r: g.getBoundingClientRect(), ghost: el });
        }
        if (bg) el.setAttribute('data-bh-hollow', [...(hollow.get(el)?.tokens || []), 'fill'].join(' '));
      } else {
        const g = standIn(r, {
          backgroundColor: cs.backgroundColor,
          borderStyle: cs.borderStyle,
          borderWidth: cs.borderWidth,
          borderColor: cs.borderColor,
          borderRadius: cs.borderRadius,
        }, r.width < 4 || r.height < 4);
        hollowOut(el, 'box');
        out.push({ el: g, r, ghost: el });
      }
    }
    // a rule drawn by ::before (each section opens on one)
    const pre = getComputedStyle(el, '::before');
    if (pre.content !== 'none' && pre.content !== 'normal' && !clear(pre.backgroundColor) && pre.display !== 'none') {
      const hgt = parseFloat(pre.height) || 1;
      const top = r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
      const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const width = Math.min(parseFloat(pre.width) || Infinity, r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      const lr = { left, top, width, height: hgt };
      if (onScreen({ ...lr, right: left + width, bottom: top + hgt })) {
        const g = standIn(lr, { backgroundColor: pre.backgroundColor }, true);
        hollowOut(el, 'before');
        out.push({ el: g, r: g.getBoundingClientRect(), ghost: el });
      }
    }
  };

  const consider = (el) => {
    if (taken.has(el) || pieces.has(el) || inside(el)) return;
    const tag = el.tagName.toUpperCase();
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    let piece = ATOMIC.has(tag) || hasOwnText(el);
    if (!piece && !el.firstElementChild) {
      // an empty box still counts when it can be seen: a rule, a cell, a swatch
      piece = !clear(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0 || cs.backgroundImage !== 'none';
    }
    if (!piece) {
      decorate(el, cs, el.getBoundingClientRect());
      return;
    }
    // transforms do nothing to inline boxes: take the nearest block around it instead
    let box = el;
    while (box && box !== document.body && getComputedStyle(box).display === 'inline') box = box.parentElement;
    if (!box || box === document.body || box.matches(ROOTS) || taken.has(box) || holders.has(box) || pieces.has(box) || inside(box)) return;
    if (box !== el) for (const t of taken) if (box.contains(t)) return;
    const r = box.getBoundingClientRect();
    if (!onScreen(r) || r.width * r.height > vw * vh * 0.6) return;
    taken.add(box);
    out.push({ el: box, r });
  };

  for (const root of document.querySelectorAll(ROOTS)) {
    if (root.closest(NEVER)) continue;
    for (const el of root.querySelectorAll('*')) {
      if (out.length >= MAX_PIECES) break;
      if (el instanceof SVGElement && el.tagName.toUpperCase() !== 'SVG') continue;
      if (el.closest(NEVER)) continue;
      consider(el);
    }
  }
  for (const m of document.querySelectorAll('.damage-layer .dmg-mark:not(.is-fading)')) {
    if (out.length >= MAX_PIECES) break;
    if (pieces.has(m)) continue;
    const r = m.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    out.push({ el: m, r, mark: true });
  }
  return out.filter((p) => p.ghost || p.mark || !inside(p.el));
}

function adopt(found, hole, now) {
  const sx = window.scrollX;
  const sy = window.scrollY;
  for (const { el, r, mark, ghost } of found) {
    const fixed = !mark && !ghost && fixedRoot(el);
    const s = el.style;
    pieces.set(el, {
      hole,
      fixed,
      mark: !!mark,
      ghost: ghost || null,
      // its centre, in page space (viewport space for fixed things like the menu)
      home: { x: r.left + r.width / 2 + (fixed ? 0 : sx), y: r.top + r.height / 2 + (fixed ? 0 : sy) },
      size: Math.max(r.width, r.height),
      // once the hole has collapsed, whatever scrolls into view is already gone
      catchAt: hole.endAt ? now - 1 : 0,
      fall: 1,
      tumble: (Math.random() - 0.5) * 2,
      prev: { transform: s.transform, transition: s.transition, opacity: s.opacity, transformOrigin: s.transformOrigin },
    });
    s.transition = 'color 0.5s ease, border-color 0.5s ease, background-color 0.5s ease';
    s.transformOrigin = '50% 50%';
  }
  hole.scrollY = sy;
}

function restore(el, p) {
  if (p.ghost) {
    el.remove();
    refill(p.ghost);
    return;
  }
  const s = el.style;
  s.transform = p.prev.transform;
  s.opacity = p.prev.opacity;
  s.visibility = '';
  s.transition = p.prev.transition;
  s.transformOrigin = p.prev.transformOrigin;
  s.transitionDelay = '';
  el.removeAttribute('data-bh');
}

/** A black hole has opened at (x, y) in page space and starts to feed. */
export function swallowBegin(id, x, y, spin, now) {
  if (returning) settle();
  if (!holes.size && !pieces.size) {
    pageBg = rgb(getComputedStyle(document.body).backgroundColor);
    bigFills.length = 0;
  }
  const hole = { id, x, y, spin: spin || 1, openAt: now, endAt: 0, scrollY: window.scrollY };
  holes.set(id, hole);
  adopt(pick(), hole, now);
  document.documentElement.classList.add('bh-feeding');
}

/** The black hole has collapsed. What was still falling goes in at once; nothing comes back. */
export function swallowEnd(id, now) {
  const hole = holes.get(id);
  if (!hole || hole.endAt) return;
  hole.endAt = now;
  pieces.forEach((p, el) => {
    if (p.hole !== hole) return;
    if (p.mark) {
      // the fight's marks are gone for good
      pieces.delete(el);
      el.remove();
      return;
    }
    if (!p.catchAt) {
      p.catchAt = now;
      p.fall = 260;
    } else {
      // hurry the rest in with the collapse
      const e = Math.min(1, (now - p.catchAt) / p.fall);
      p.fall = Math.min(p.fall, (now - p.catchAt) + 260 * (1 - e) + 1);
    }
  });
}

/** How far the front of hole `id` has got, in CSS px. */
export function frontOf(id, now) {
  const hole = holes.get(id);
  if (!hole) return 0;
  if (hole.endAt) return Infinity;
  return ((now - hole.openAt) / FRONT_MS) * Math.hypot(window.innerWidth, window.innerHeight);
}

/** True once a hole has eaten the page and collapsed: the fight goes on in space. */
export const pageGone = () => !returning && [...holes.values()].some((h) => h.endAt);

const homeOf = (p) => (p.fixed ? p.home : { x: p.home.x - window.scrollX, y: p.home.y - window.scrollY });

/**
 * Move every piece for this frame. sizeOf(id) gives a hole's horizon radius in
 * CSS px. Returns, for each hole id, how much of what it caught is already in (0..1).
 */
export function swallowStep(now, sizeOf) {
  const eaten = {};
  if (!holes.size || returning) return eaten;
  const diag = Math.hypot(window.innerWidth, window.innerHeight);
  // the page scrolled far enough to show pieces nobody has caught yet
  const last = [...holes.values()].pop();
  if (Math.abs(window.scrollY - last.scrollY) > 140) adopt(pick(), last, now);
  const count = {};
  const done = {};
  pieces.forEach((p, el) => {
    const hole = p.hole;
    const cx = hole.x - window.scrollX;
    const cy = hole.y - window.scrollY;
    const h = homeOf(p);
    const dx = h.x - cx;
    const dy = h.y - cy;
    const r0 = Math.hypot(dx, dy) || 1;
    const a0 = Math.atan2(dy, dx);
    count[hole.id] = (count[hole.id] || 0) + 1;

    // the front reaches it, then it falls in: slowly at first, then all at once
    if (!p.catchAt && !hole.endAt) {
      const front = ((now - hole.openAt) / FRONT_MS) * diag;
      if (front >= r0 - p.size * 0.3) {
        p.catchAt = now;
        p.fall = 950 + 700 * Math.min(1, r0 / diag) + Math.random() * 300;
        el.setAttribute('data-bh', '');
      }
    }
    const e = p.catchAt ? Math.min(1, (now - p.catchAt) / p.fall) : 0;
    if (e >= 1) {
      done[hole.id] = (done[hole.id] || 0) + 1;
      if (p.inside) return; // already gone: nothing to move
      p.inside = true;
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      return;
    }
    if (e <= 0) return;
    const k = e * e * (0.3 + 0.7 * e); // accelerates as it falls
    const r = r0 * (1 - k);
    // it orbits faster the closer it gets, the way a falling thing does
    const turn = hole.spin * (0.9 * e + 1.9 * k * k);
    const a = a0 + turn;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    // tidal pull: stretched along the fall, squeezed across it, more the closer it gets
    const rs = sizeOf(hole.id) || 30;
    const tide = Math.min(1, (rs * 5) / Math.max(r, 1));
    const along = 1 + 1.6 * k * k + 1.4 * tide * tide;
    const across = Math.max(0.05, 1 - 0.85 * k - 0.3 * tide);
    const shrink = Math.max(0.02, 1 - 0.93 * k);
    const spinSelf = turn * 0.8 + p.tumble * k * 1.5;
    el.style.transform = `translate(${(x - h.x).toFixed(1)}px, ${(y - h.y).toFixed(1)}px) rotate(${a.toFixed(3)}rad) scale(${(along * shrink).toFixed(3)}, ${(across * shrink).toFixed(3)}) rotate(${(spinSelf - a).toFixed(3)}rad)`;
    // it dims as it nears the horizon (redshift), and is gone once it crosses
    const fade = Math.max(0, Math.min(1, (r - rs * 1.1) / (rs * 3)));
    el.style.opacity = fade.toFixed(3);
  });
  holes.forEach((hole, id) => {
    eaten[id] = count[id] ? (done[id] || 0) / count[id] : 1;
  });
  return eaten;
}

function finish() {
  for (const el of [...hollow.keys()]) {
    const h = hollow.get(el);
    h.left = 1;
    refill(el);
  }
  for (const f of bigFills) f.el.removeAttribute('data-bh-hollow');
  bigFills.length = 0;
  decorated.clear();
  ghostLayer?.remove();
  ghostLayer = null;
  document.documentElement.classList.remove('bh-feeding');
}

/**
 * What the space behind the page needs this frame: the page colour, the large
 * backgrounds it must keep painting, each hole's front, and how far the page
 * has come back (0..1).
 */
export function spaceState(now) {
  const list = [];
  const diag = Math.hypot(window.innerWidth, window.innerHeight);
  holes.forEach((hole) => {
    list.push({
      id: hole.id,
      x: hole.x - window.scrollX,
      y: hole.y - window.scrollY,
      front: Math.min(diag * 1.3, ((now - hole.openAt) / FRONT_MS) * diag),
      ended: hole.endAt,
    });
  });
  const fills = bigFills.slice(0, 3).map((f) => {
    const r = f.el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, color: f.color };
  });
  const u = returning ? Math.min(1, (now - returning) / (BACK_MS * 0.85)) : 0;
  const back = u * u * (3 - 2 * u);
  return { on: document.documentElement.classList.contains('bh-feeding'), bg: pageBg, fills, holes: list, back };
}

// True while the page is (partly) eaten, so the fighters' lines stay as they were.
export const pulling = () => pieces.size > 0 && !returning;

function settle() {
  window.clearTimeout(returnTimer);
  pieces.forEach((p, el) => {
    if (p.mark && p.catchAt) el.remove();
    else restore(el, p);
  });
  pieces.clear();
  holes.clear();
  returning = 0;
  finish();
}

/**
 * Give the page back. gently: it fades back in where it was, piece by piece
 * (the fight is over); otherwise at once (the page is leaving).
 */
export function releaseAll(gently = false, now = performance.now()) {
  if (!gently || !pieces.size) {
    settle();
    return;
  }
  if (returning) return;
  returning = now;
  pieces.forEach((p, el) => {
    if (p.mark) return;
    const s = el.style;
    s.transition = 'none';
    s.transform = p.ghost ? '' : p.prev.transform;
    s.opacity = '0';
    s.visibility = '';
    el.removeAttribute('data-bh');
  });
  void document.body.offsetHeight; // start every fade from nothing
  pieces.forEach((p, el) => {
    if (p.mark) return;
    const s = el.style;
    s.transition = 'opacity 0.6s ease';
    s.transitionDelay = `${Math.round(Math.random() * 520)}ms`;
    s.opacity = p.ghost ? '1' : p.prev.opacity || '1';
  });
  returnTimer = window.setTimeout(settle, BACK_MS);
}
