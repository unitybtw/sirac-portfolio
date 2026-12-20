// The theme changes in a 1-bit wave: the new page grows out of the switch in
// a circle, and its edge is not a line but a band of ordered (Bayer) dither,
// the way a 1-bit screen would fade one picture into another. Inside the edge
// a few pixels of the old background linger; outside it, a few of the new
// one run ahead.
//
// The circle is a clip on the new page (View Transitions). The dither band is
// drawn on a low-resolution canvas that is part of the new page, so the
// browser shows it live, above both pictures.

const CELL = 4; // CSS px per dither pixel
const BAND = 150; // CSS px of dither across the edge
const DURATION = 1050;

// 8x8 Bayer matrix, as thresholds in 0..1
const BAYER = (() => {
  const m = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ];
  return Float32Array.from(m, (v) => (v + 0.5) / 64);
})();

// slow start out of the switch, a quick sweep, a soft landing
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const rgba = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  // ImageData is little-endian RGBA packed into a Uint32
  return (255 << 24) | ((n & 0xff) << 16) | (((n >> 8) & 0xff) << 8) | ((n >> 16) & 0xff);
};

/**
 * Run `commit` (which switches the theme) inside a dithered wave from (x, y).
 * from / to: the old and new background colours (#rrggbb).
 */
export function themeWave(commit, { x, y, from, to }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) {
    commit();
    return;
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cw = Math.ceil(vw / CELL);
  const ch = Math.ceil(vh / CELL);
  const canvas = document.createElement('canvas');
  canvas.className = 'theme-wave';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  document.body.appendChild(canvas);
  const img = ctx.createImageData(cw, ch);
  const px = new Uint32Array(img.data.buffer);
  const oldPx = rgba(from);
  const newPx = rgba(to);
  const far = Math.max(Math.hypot(x, y), Math.hypot(vw - x, y), Math.hypot(x, vh - y), Math.hypot(vw - x, vh - y)) + BAND;
  const radiusAt = (t) => Math.max(0, ease(t) * far);
  const half = BAND / 2;

  const paint = (r) => {
    px.fill(0);
    const lo = Math.max(0, r - half);
    const hi = r + half;
    const y0 = Math.max(0, Math.floor((y - hi) / CELL));
    const y1 = Math.min(ch - 1, Math.ceil((y + hi) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      const dy = cy * CELL + CELL / 2 - y;
      const span = Math.sqrt(Math.max(0, hi * hi - dy * dy));
      const x0 = Math.max(0, Math.floor((x - span) / CELL));
      const x1 = Math.min(cw - 1, Math.ceil((x + span) / CELL));
      const row = cy * cw;
      const brow = (cy & 7) * 8;
      for (let cx = x0; cx <= x1; cx++) {
        const dx = cx * CELL + CELL / 2 - x;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < lo || d > hi) continue;
        const th = BAYER[brow + (cx & 7)];
        if (d < r) {
          // inside: the old background lingers, more of it toward the edge
          if (th < 0.5 * ((d - lo) / half) ** 1.4) px[row + cx] = oldPx;
        } else if (th < 0.5 * (1 - (d - r) / half) ** 1.4) {
          // outside: the new background runs ahead
          px[row + cx] = newPx;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  const root = document.documentElement;
  root.classList.add('transition-theme');
  const vt = document.startViewTransition(commit);
  let raf = 0;
  const done = () => {
    cancelAnimationFrame(raf);
    canvas.remove();
    root.classList.remove('transition-theme');
  };
  vt.ready.then(() => {
    // the same easing for the clip and the band, sampled so they stay in step
    const frames = [];
    for (let i = 0; i <= 24; i++) frames.push({ clipPath: `circle(${radiusAt(i / 24).toFixed(1)}px at ${x}px ${y}px)` });
    root.animate(frames, { duration: DURATION, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' });
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / DURATION);
      paint(radiusAt(t));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    step();
  }).catch(done);
  vt.finished.finally(done);
}
