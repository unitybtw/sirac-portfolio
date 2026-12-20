import { useEffect, useRef } from 'react';

// The theme switch: a small 1-bit pixel track with a knob that is a sun on
// the light page and a moon on the dark one. When it flips, the knob springs
// across a cell at a time, leaving a dithered smear, and an eclipse slides
// over the sun to cut the crescent; the rays pull in as the bite arrives. On
// the dark side a few stars come out one by one and twinkle; on the light
// side a cloud waits. Hovering nudges the knob toward the other side and
// makes the sun's rays flare.

const W = 26; // grid, in cells (odd height, so the knob sits on a cell)
const H = 13;
const CELL = 2; // CSS px per cell on a wide screen (1.5 on a phone; see studio.css)
const MID = H / 2;
const LEFT = 6; // knob's cell column at each end
const TRAVEL = W - 13;

const RAYS = [[0, -4], [0, 4], [-4, 0], [4, 0], [-3, -3], [3, -3], [-3, 3], [3, 3]];
const STARS = [
  [3, 4, 0.5],
  [7, 2, 0.62],
  [5, 9, 0.74],
  [10, 6, 0.84],
  [12, 3, 0.92],
];
const CLOUD = ['.##..', '#####'];

const inTrack = (x, y) => {
  // a pill, in cell centres
  const px = x + 0.5;
  const py = y + 0.5;
  if (px < MID) return (px - MID) ** 2 + (py - MID) ** 2 <= MID * MID;
  if (px > W - MID) return (px - (W - MID)) ** 2 + (py - MID) ** 2 <= MID * MID;
  return py > 0 && py < H;
};
const OUTLINE = new Set();
const INSIDE = new Set();
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (!inTrack(x, y)) continue;
    const edge = !inTrack(x - 1, y) || !inTrack(x + 1, y) || !inTrack(x, y - 1) || !inTrack(x, y + 1);
    (edge ? OUTLINE : INSIDE).add(y * W + x);
  }
}

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export default function ThemeSwitch({ theme, onToggle, tr }) {
  const canvasRef = useRef(null);
  const sim = useRef({ p: theme === 'dark' ? 1 : 0, v: 0, target: theme === 'dark' ? 1 : 0, hover: false, key: '' });

  useEffect(() => {
    sim.current.target = theme === 'dark' ? 1 : 0;
    sim.current.wake?.();
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let raf = 0;
    let timer = 0;
    let last = performance.now();
    let dpr = 0;
    // runs only while something moves; at rest it sleeps, waking just for the next star twinkle
    const wake = () => {
      clearTimeout(timer);
      timer = 0;
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    const state = sim.current;
    state.wake = wake;
    const resized = () => { state.key = ''; wake(); };

    function frame(now) {
      raf = 0;
      const st = sim.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // a spring with a little overshoot: the track clips the knob, so it squashes against the end
      const goal = st.target + (st.hover ? (st.target ? -0.09 : 0.09) : 0);
      st.v += ((goal - st.p) * 300 - st.v * 21) * dt;
      st.p += st.v * dt;
      if (Math.abs(goal - st.p) < 0.0005 && Math.abs(st.v) < 0.002) {
        st.p = goal;
        st.v = 0;
      }

      // drawn at the size the page shows it (smaller on phones), one canvas pixel per screen pixel
      const ratio = (window.devicePixelRatio || 1) * (canvas.clientWidth || W * CELL) / W;
      if (ratio !== dpr) {
        dpr = ratio;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const m = smooth(clamp01(st.p)); // sun 0 .. moon 1
      // the knob moves a whole cell at a time, as a 1-bit sprite would
      const col = LEFT + Math.round(TRAVEL * st.p);
      // fast enough, and it leaves a dithered smear behind it
      const trail = Math.abs(st.v) > 2.2 ? -Math.sign(st.v) * Math.min(3, Math.round(Math.abs(st.v) / 2.2)) : 0;
      const twinkle = Math.floor(now / (st.hover ? 200 : 650));
      const flare = st.hover && m < 0.2 ? Math.floor(now / 170) % 2 : 0;
      const ink = getComputedStyle(canvas).color;
      const key = `${col}|${m.toFixed(2)}|${trail}|${m > 0.45 ? twinkle : 0}|${flare}|${dpr}|${ink}`;
      if (key !== st.key) {
        st.key = key;
        draw(ctx, { col, m, trail, twinkle, flare, c: dpr, ink });
      }
      const moving = st.v !== 0 || st.p !== goal;
      if (moving || st.hover) raf = requestAnimationFrame(frame);
      else if (m > 0.45 && !document.hidden) {
        const period = 650;
        timer = setTimeout(wake, period - (now % period) + 5);
      }
    }
    raf = requestAnimationFrame(frame);
    const visibility = () => { if (!document.hidden) wake(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resized);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      state.wake = null;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resized);
    };
  }, []);

  const dark = theme === 'dark';
  const label = dark ? (tr ? 'Açık temaya geç' : 'Switch to light theme') : (tr ? 'Koyu temaya geç' : 'Switch to dark theme');
  return (
    <button
      type="button"
      className="theme-switch"
      role="switch"
      aria-checked={dark}
      aria-label={tr ? 'Koyu tema' : 'Dark theme'}
      title={label}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onToggle({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      onPointerEnter={() => { sim.current.hover = true; sim.current.wake?.(); }}
      onPointerLeave={() => { sim.current.hover = false; sim.current.wake?.(); }}
      onFocus={() => { sim.current.hover = true; sim.current.wake?.(); }}
      onBlur={() => { sim.current.hover = false; sim.current.wake?.(); }}
    >
      <canvas ref={canvasRef} className="theme-switch-pixels" aria-hidden="true" />
    </button>
  );
}

function draw(ctx, { col, m, trail, twinkle, flare, c, ink }) {
  ctx.clearRect(0, 0, W * c, H * c);
  ctx.fillStyle = ink;
  const lit = new Set();
  // whole screen pixels only, even when a cell is 1.5 of them
  const cellAt = (x, y) => {
    const x0 = Math.round(x * c);
    const y0 = Math.round(y * c);
    ctx.fillRect(x0, y0, Math.round((x + 1) * c) - x0, Math.round((y + 1) * c) - y0);
  };
  const dot = (x, y) => {
    if (!INSIDE.has(y * W + x) || lit.has(y * W + x)) return;
    lit.add(y * W + x);
    cellAt(x, y);
  };
  for (const i of OUTLINE) cellAt(i % W, Math.floor(i / W));

  // the knob: a sun that an eclipse turns into a moon
  const cx = col + 0.5;
  const cy = MID;
  const core = 2.3 + 1.2 * m;
  const bite = 1 - (1 - m) ** 2; // slides in, slowing as it settles
  const bx = cx + 7 - 4.9 * bite;
  const by = cy - 5 + 3 * bite;
  const lightAt = (x, y) => {
    const px = x + 0.5;
    const py = y + 0.5;
    return Math.hypot(px - cx, py - cy) <= core && Math.hypot(px - bx, py - by) > 2.55;
  };
  for (let y = 1; y < H - 1; y++) {
    for (let x = col - 4; x <= col + 4; x++) if (lightAt(x, y)) dot(x, y);
  }
  // the smear it leaves when it flies: the core again, behind it, checkered
  for (let k = 1; trail && k <= Math.abs(trail); k++) {
    const sx = Math.sign(trail) * k;
    for (let y = 1; y < H - 1; y++) {
      for (let x = col - 3; x <= col + 3; x++) {
        if ((x + y + k) % 2 && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= 2.3 - k * 0.35) dot(x + sx, y);
      }
    }
  }
  // rays, pulled in as the bite arrives; hovering makes them flare
  const reach = m < 0.2 ? 4 + flare : m < 0.45 ? 3 : 0;
  if (reach) {
    for (const [ox, oy] of RAYS) dot(Math.floor(cx + (ox * reach) / 4), Math.floor(cy + (oy * reach) / 4));
  }

  // night: stars come out one after another, and one at a time flares
  STARS.forEach(([x, y, at], n) => {
    if (m < at || Math.abs(x - col) < 5) return;
    dot(x, y);
    if ((twinkle + n) % STARS.length === 0 && m > 0.95) {
      dot(x + 1, y);
      dot(x - 1, y);
      dot(x, y + 1);
      dot(x, y - 1);
    }
  });

  // day: a small cloud, gone before the stars arrive
  if (m < 0.3) {
    CLOUD.forEach((row, ry) => {
      [...row].forEach((ch, rx) => {
        const x = 15 + rx;
        if (ch === '#' && Math.abs(x - col) > 4) dot(x, 6 + ry);
      });
    });
  }
}
