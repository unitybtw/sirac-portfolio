import { useEffect, useRef } from 'react';

// The CV button is a small printer. Point at it and a slot opens along its
// bottom edge; a 1-bit sheet feeds out of it and a print head types the page
// line by line, laid out like the real CV (name, rule, headings, dated
// entries, two-column skills). The label rolls from CV to PDF. Click, and the
// sheet tears off and falls apart in a dither while the PDF opens. Leave, and
// it is pulled back in. Same pixel grid as the theme switch beside it.

const W = 22; // sheet, in cells
const H = 31;
const CELL = 2; // CSS px per cell
const DROP = 12; // room under the sheet for it to fall, in cells
const CW = W + 1; // one more column and row for the hard shadow
const CH = H + 1 + DROP;

// [row, from, to, kind]: ink is solid, dim is a 50% dither
const PAGE = [
  [2, 2, 13, 'ink'], [3, 2, 13, 'ink'], // name
  [5, 2, 12, 'dim'], // role
  [6, 2, 17, 'dim'], // contact
  [8, 2, 19, 'ink'], // rule
  [10, 2, 8, 'ink'], // education
  [12, 2, 11, 'ink'], [12, 16, 19, 'ink'],
  [13, 2, 15, 'dim'], [14, 2, 18, 'dim'],
  [16, 2, 9, 'ink'], [16, 16, 19, 'ink'],
  [17, 2, 13, 'dim'],
  [19, 2, 9, 'ink'], // skills
  [21, 2, 10, 'dim'], [21, 12, 19, 'dim'],
  [22, 2, 8, 'dim'], [22, 12, 17, 'dim'],
  [24, 2, 12, 'ink'], // projects
  [26, 2, 10, 'ink'], [26, 15, 19, 'ink'],
  [27, 2, 19, 'dim'], [28, 2, 14, 'dim'],
];
const INK = new Map(); // cell index -> 'ink' | 'dim'
for (const [y, a, b, kind] of PAGE) for (let x = a; x <= b; x++) INK.set(y * W + x, kind);
const FOLD = 3; // dog-ear, top right

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];

export default function CvButton({ href, tr }) {
  const canvasRef = useRef(null);
  const sim = useRef({ open: false, s: 0, v: 0, q: 0, eject: -1, wake: null });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const st = sim.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let last = 0;
    let dpr = 0;
    let shown = false;

    const draw = (top, cursor, eject) => {
      const ratio = window.devicePixelRatio || 1;
      if (ratio !== dpr) {
        dpr = ratio;
        canvas.width = Math.round(CW * CELL * dpr);
        canvas.height = Math.round(CH * CELL * dpr);
      }
      const c = CELL * dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (top <= -H - 1) return;
      const ink = getComputedStyle(canvas).color;
      const paper = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#fff';
      // cells eaten by the dissolve as the torn sheet falls
      const gone = (x, y) => eject > 0 && bayer(x, y) < eject;
      const cell = (x, y, color) => {
        const py = top + y;
        if (py < 0 || py >= CH || gone(x, y)) return;
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x * c), Math.round(py * c), Math.ceil(c), Math.ceil(c));
      };
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const fx = x - (W - FOLD);
          if (fx >= 0 && y < FOLD) {
            // the dog-ear: cut away above the diagonal, folded flap below it
            if (fx > y) continue;
            cell(x, y, fx === y || x === W - 1 || y === FOLD - 1 ? ink : ((x + y) & 1 ? ink : paper));
            continue;
          }
          const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
          if (edge) { cell(x, y, ink); continue; }
          const i = y * W + x;
          const kind = INK.get(i);
          const printed = i < cursor;
          if (kind && printed && (kind === 'ink' || ((x + y) & 1) === 0)) cell(x, y, ink);
          else cell(x, y, paper);
        }
        // hard shadow, one cell to the right, dithered
        if (y > 0 && ((y + 1) & 1)) cell(W, y + 1, ink);
      }
      for (let x = 1; x <= W; x++) if (x & 1) cell(x, H, ink);
      // the print head rides on the line being printed
      if (cursor > 0 && cursor < W * H && eject < 0) {
        const row = Math.floor(cursor / W);
        const col = cursor % W;
        if (row > 0 && row < H - 1) for (let x = Math.max(1, col - 1); x <= Math.min(W - 2, col); x++) cell(x, row, ink);
      }
    };

    function frame(now) {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      const still = reduced.matches;
      if (st.eject >= 0) {
        // torn off: it drops with a little gravity and dithers away
        st.eject = still ? 1 : st.eject + dt / 0.55;
        if (st.eject >= 1) { st.eject = -1; st.s = 0; st.v = 0; st.q = 0; }
      } else {
        const goal = st.open ? 1 : 0;
        if (still) { st.s = goal; st.v = 0; } else {
          // a spring with a touch of overshoot, so the sheet settles with a tug
          st.v += ((goal - st.s) * 190 - st.v * 19) * dt;
          st.s += st.v * dt;
          if (Math.abs(goal - st.s) < 0.002 && Math.abs(st.v) < 0.01) { st.s = goal; st.v = 0; }
        }
        if (st.open && st.s > 0.2) st.q = still ? 1 : Math.min(1, st.q + dt / 0.8);
        if (!st.open && st.s < 0.02) st.q = 0;
      }
      const falling = st.eject >= 0 ? st.eject : 0;
      const top = st.eject >= 0
        ? Math.round(falling * falling * DROP)
        : Math.round((st.s - 1) * (H + 1));
      draw(top, st.eject >= 0 ? W * H : Math.floor(st.q * W * H), st.eject >= 0 ? falling : -1);
      shown = top > -H - 1;
      canvas.dataset.state = st.eject >= 0 ? 'tear' : st.open ? (st.q < 1 ? 'print' : 'ready') : shown ? 'retract' : 'idle';
      const settled = st.eject < 0 && st.v === 0 && (st.open ? st.s === 1 && st.q === 1 : st.s === 0);
      if (!settled) raf = requestAnimationFrame(frame);
      else last = 0;
    }
    const wake = () => {
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    st.wake = wake;
    const themed = new MutationObserver(wake);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', wake);
    return () => {
      cancelAnimationFrame(raf);
      st.wake = null;
      themed.disconnect();
      window.removeEventListener('resize', wake);
    };
  }, []);

  // only where there is a pointer that hovers: on a phone a tap just opens the PDF
  const set = (open) => (e) => {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    sim.current.open = open;
    sim.current.wake?.();
  };
  const tear = () => {
    const st = sim.current;
    if (st.s < 0.3 && !st.open) return;
    st.q = 1;
    st.eject = 0;
    st.wake?.();
  };

  return (
    <span className="cv-printer">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="cv-button"
        aria-label={tr ? 'CV, PDF yeni sekmede açılır' : 'CV, opens the PDF in a new tab'}
        onPointerEnter={set(true)}
        onPointerLeave={set(false)}
        onFocus={(e) => {
          // keyboard focus prints a sheet too; a mouse click's focus must not hold one open
          if (!e.currentTarget.matches(':focus-visible')) return;
          sim.current.open = true;
          sim.current.wake?.();
        }}
        onBlur={() => { sim.current.open = false; sim.current.wake?.(); }}
        onClick={tear}
      >
        <span className="cv-roll" aria-hidden="true">
          <span>CV</span>
          <span>PDF</span>
        </span>
      </a>
      <canvas ref={canvasRef} className="cv-sheet" aria-hidden="true" />
    </span>
  );
}
