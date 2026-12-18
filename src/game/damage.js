import { fight } from './fightStore';

// Cosmetic damage to the page during the knight fight. Hit elements shake and
// lean further with every hit; bolts, cracks and sword cuts are pixel marks on
// a layer above the page. repairSite() puts everything back.

const PX = 3;
const MARK_CELLS = 21;
const MAX_MARKS = 70;
// how long a mark stays before it fades out: bullet holes go quickly, big damage lingers
const MARK_LIFE = { hole: 5000, slash: 11000, bolt: 13000, crack: 13000 };
// a new mark this close to one of the same kind adds nothing
const MARK_GAP = { hole: 12, slash: 18, bolt: 22, crack: 26 };
const SKIP = [
  'html', 'body', 'main', 'section', 'footer', 'header', 'nav', 'form', 'ul', 'dl',
  '.grid', '.section-body', '.games-band', '.projects', '.project', '.project-text', '.hero', '.contact',
  '#root', '.damage-layer', '.fight-hud', 'svg', 'svg *',
].join(', ');

const touched = new Map();
let layer = null;

function ensureLayer() {
  if (!layer || !layer.isConnected) {
    layer = document.createElement('div');
    layer.className = 'damage-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}

// The element a hit at this screen point should land on: something small
// enough to knock around, never a whole section or the page itself.
export function targetAt(clientX, clientY) {
  if (clientX < 0 || clientY < 0 || clientX > window.innerWidth || clientY > window.innerHeight) return null;
  let el = document.elementFromPoint(clientX, clientY);
  const maxArea = window.innerWidth * window.innerHeight * 0.35;
  while (el && el !== document.body) {
    if (el.closest('.fight-hud, .damage-layer')) return null;
    if (!el.matches(SKIP) && getComputedStyle(el).display !== 'inline') {
      const r = el.getBoundingClientRect();
      if (r.width * r.height < maxArea && r.width > 4 && r.height > 4) return el;
    }
    el = el.parentElement;
  }
  return null;
}

export function hitElement(el, { dir = 1, power = 1 } = {}) {
  if (!el) return;
  let t = touched.get(el);
  if (!t) {
    const s = el.style;
    t = { hits: 0, rot: 0, ty: 0, prev: { rotate: s.rotate, translate: s.translate, transition: s.transition, transformOrigin: s.transformOrigin } };
    touched.set(el, t);
    s.transformOrigin = dir > 0 ? '0% 100%' : '100% 100%';
    el.addEventListener('animationend', () => el.classList.remove('dmg-hit'));
  }
  t.hits += power;
  const kick = (0.6 + Math.random() * 0.8) * (dir || 1) * power;
  t.rot = Math.max(-20, Math.min(20, t.rot + kick * (t.hits > 4 ? 4 : 1.6)));
  if (t.hits >= 6) t.ty = Math.min(56, t.ty + (4 + Math.random() * 6) * power);
  el.style.transition = 'rotate .3s cubic-bezier(.3,1.7,.5,1), translate .3s cubic-bezier(.3,1.7,.5,1)';
  el.style.rotate = `${t.rot.toFixed(1)}deg`;
  el.style.translate = `0 ${Math.round(t.ty)}px`;
  if (!el.classList.contains('dmg-hit')) el.classList.add('dmg-hit');
  if (!fight.get().damaged) fight.set({ damaged: true });
}

function cellsFor(kind, angle) {
  const c = (MARK_CELLS - 1) / 2;
  const cells = [];
  const put = (x, y) => cells.push([Math.round(x), Math.round(y)]);
  if (kind === 'hole') {
    // a small clean hole with one or two hairline cracks
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(c + x, c + y);
    const cracks = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < cracks; i++) {
      const a = Math.random() * Math.PI * 2;
      for (let k = 2; k < 4; k++) put(c + 0.5 + Math.cos(a) * k, c + 0.5 + Math.sin(a) * k);
    }
  } else if (kind === 'bolt') {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let i = 0; i < 9; i++) put(c - dx * i, c - dy * i);
    for (const k of [7, 8]) {
      put(c - dx * k - dy, c - dy * k + dx);
      put(c - dx * k + dy, c - dy * k - dx);
    }
    for (let i = 0; i < 3; i++) put(c + (Math.random() * 4 - 2), c + (Math.random() * 4 - 2));
  } else if (kind === 'slash') {
    const a = angle + (Math.random() - 0.5) * 0.5;
    for (let i = -8; i <= 8; i++) {
      if (Math.abs(i) === 3 || Math.abs(i) === 6) continue;
      put(c + Math.cos(a) * i, c + Math.sin(a) * i);
    }
  } else {
    for (let b = 0; b < 3; b++) {
      let x = c;
      let y = c;
      let d = Math.floor(Math.random() * 8);
      const len = 4 + Math.floor(Math.random() * 5);
      for (let i = 0; i < len; i++) {
        if (Math.random() < 0.35) d = (d + (Math.random() < 0.5 ? 1 : 7)) % 8;
        x += [1, 1, 0, -1, -1, -1, 0, 1][d];
        y += [0, 1, 1, 1, 0, -1, -1, -1][d];
        put(x, y);
      }
    }
  }
  return cells.filter(([x, y]) => x >= 0 && y >= 0 && x < MARK_CELLS && y < MARK_CELLS);
}

// kind: 'bolt' (angle = flight direction), 'slash' or 'crack'. Page coordinates.
export function addMark(kind, pageX, pageY, angle = 0) {
  const host = ensureLayer();
  const gap = MARK_GAP[kind] || 16;
  for (const m of host.children) {
    if (m.dataset.kind === kind && !m.classList.contains('is-fading') && Math.abs(m._x - pageX) < gap && Math.abs(m._y - pageY) < gap) {
      if (!fight.get().damaged) fight.set({ damaged: true });
      return;
    }
  }
  const px = kind === 'hole' ? 2 : PX;
  const size = MARK_CELLS * px;
  const canvas = document.createElement('canvas');
  canvas.width = MARK_CELLS;
  canvas.height = MARK_CELLS;
  canvas.className = `dmg-mark is-${kind}`;
  canvas.dataset.kind = kind;
  canvas._x = pageX;
  canvas._y = pageY;
  canvas.style.left = `${Math.round(pageX - size / 2)}px`;
  canvas.style.top = `${Math.round(pageY - size / 2)}px`;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  for (const [x, y] of cellsFor(kind, angle)) ctx.fillRect(x, y, 1, 1);
  host.appendChild(canvas);
  const fade = () => {
    if (canvas.classList.contains('is-fading')) return;
    canvas.classList.add('is-fading');
    window.setTimeout(() => canvas.remove(), 700);
  };
  window.setTimeout(fade, MARK_LIFE[kind] || 10000);
  // too many at once: the oldest fade first
  const live = [...host.children].filter((m) => !m.classList.contains('is-fading'));
  for (let i = 0; i < live.length - MAX_MARKS; i++) {
    live[i].classList.add('is-fading');
    const old = live[i];
    window.setTimeout(() => old.remove(), 700);
  }
  if (!fight.get().damaged) fight.set({ damaged: true });
}

export function repairSite() {
  touched.forEach((t, el) => {
    el.classList.remove('dmg-hit');
    el.style.transition = 'rotate .6s cubic-bezier(.2,.8,.2,1), translate .6s cubic-bezier(.2,.8,.2,1)';
    el.style.rotate = t.prev.rotate;
    el.style.translate = t.prev.translate;
    window.setTimeout(() => {
      el.style.transition = t.prev.transition;
      el.style.transformOrigin = t.prev.transformOrigin;
    }, 650);
  });
  touched.clear();
  if (layer) {
    const old = layer;
    layer = null;
    old.classList.add('is-repairing');
    window.setTimeout(() => old.remove(), 600);
  }
  const phase = fight.get().phase;
  fight.set({ damaged: false, phase: phase === 'won' || phase === 'lost' ? 'idle' : phase });
}

// ── geometry of a damaged page ─────────────────────────────────────
// A tilted element's bounding box is not where its edges are. These helpers
// give the real edges, so the knight and the soldier can walk on a sloped line.

// The damaged elements that contain el (el included), outermost first.
function bentAround(el) {
  const list = [];
  touched.forEach((_, t) => { if (t.contains(el)) list.push(t); });
  return list.sort((a, b) => (a.contains(b) ? -1 : b.contains(a) ? 1 : 0));
}

const deg = (v) => (v && v !== 'none' ? parseFloat(v) || 0 : 0);

// rotate, translate and transform around transform-origin, as CSS applies them
function ownMatrix(el, rect) {
  const cs = getComputedStyle(el);
  const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
  const [tx = 0, ty = 0] = cs.translate && cs.translate !== 'none' ? cs.translate.split(' ').map(parseFloat) : [];
  const m = new DOMMatrix()
    .translate(rect.left + ox, rect.top + oy)
    .translate(tx, ty)
    .rotate(deg(cs.rotate));
  if (cs.transform && cs.transform !== 'none') m.multiplySelf(new DOMMatrix(cs.transform));
  return m.translate(-(rect.left + ox), -(rect.top + oy));
}

// The element's box as laid out (viewport coordinates) and the matrix that
// carries that box to where it is drawn now; matrix is null when nothing bends it.
export function layoutOf(el, memo = new Map()) {
  if (memo.has(el)) return memo.get(el);
  const r = el.getBoundingClientRect();
  const chain = touched.size ? bentAround(el) : [];
  let out;
  if (!chain.length) {
    out = { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, matrix: null };
  } else {
    const m = new DOMMatrix();
    for (const t of chain) {
      const box = t === el ? null : layoutOf(t, memo).rect;
      if (box) m.multiplySelf(ownMatrix(t, box));
    }
    // a transformed box's bounds are centred on its transformed centre
    const w = el.offsetWidth || r.width;
    const h = el.offsetHeight || r.height;
    const outer = m.inverse().transformPoint({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    let c = outer;
    if (chain.includes(el)) {
      // el bends itself: solve for the centre that its own matrix sends to `outer`
      const guess = { left: c.x - w / 2, top: c.y - h / 2, right: c.x + w / 2, bottom: c.y + h / 2 };
      for (let i = 0; i < 6; i++) {
        const own = ownMatrix(el, guess);
        c = own.inverse().transformPoint(outer);
        Object.assign(guess, { left: c.x - w / 2, top: c.y - h / 2, right: c.x + w / 2, bottom: c.y + h / 2 });
      }
      m.multiplySelf(ownMatrix(el, guess));
    }
    out = { rect: { left: c.x - w / 2, top: c.y - h / 2, right: c.x + w / 2, bottom: c.y + h / 2 }, matrix: m };
  }
  memo.set(el, out);
  return out;
}
