import { useEffect, useRef } from 'react';

// A tiny 1-bit scene for each project in the "More work" table, showing what it
// does: keys that make sound, a hand that moves a window, a game playing itself.
// Twelve frames a second, only while on screen; faster while its row is hovered.

const W = 44;
const H = 20;

const HAND = {
  open: ['..#.#.#..', '..#.#.#..', '..#.#.#.#', '#.#.#.#.#', '#.#######', '#########', '.########', '..######.', '...####..'],
  shut: ['.........', '.........', '..######.', '.########', '#########', '#########', '.########', '..######.', '...####..'],
};

const SCENES = {
  // a row of keys; the one that goes down sends a wave along the line above
  signal() {
    const wave = [];
    let key = 2;
    let down = 0;
    let wait = 3;
    return (dot, rect) => {
      if (down > 0) down--;
      else if (--wait <= 0) {
        key = (key + 1 + Math.floor(Math.random() * 4)) % 6;
        down = 3;
        wait = 1 + Math.floor(Math.random() * 5);
        wave.push({ x: 4 + key * 7, r: 0 });
      }
      for (const w of wave) w.r += 2;
      while (wave.length && wave[0].r > 40) wave.shift();
      for (let x = 0; x < W; x++) {
        let y = 0;
        for (const w of wave) {
          const d = Math.abs(Math.abs(x - w.x) - w.r);
          if (d < 5) y += Math.cos(d * 1.3) * (5 - d) * Math.max(0, 1 - w.r / 40) * ((x + w.r) % 2 ? 1.2 : -1.2);
        }
        const top = Math.round(5 + Math.max(-5, Math.min(4, y)));
        for (let k = Math.min(5, top); k <= Math.max(5, top); k++) dot(x, k);
      }
      for (let i = 0; i < 6; i++) {
        const x = 1 + i * 7;
        const pressed = i === key && down > 0;
        if (pressed) rect(x, 15, 6, 4, true);
        else { rect(x, 12, 6, 6, false); rect(x, 18, 6, 1, true); }
      }
    };
  },
  // an open hand reaches a window, closes on it, carries it across and lets go
  aether() {
    let t = 0;
    let side = 0;
    const ease = (v) => v * v * (3 - 2 * v);
    return (dot, rect) => {
      t++;
      const LEG = 46;
      const at = t % LEG;
      if (at === 0) side = 1 - side;
      const [from, to] = side ? [28, 2] : [2, 28];
      const carry = ease(Math.max(0, Math.min(1, (at - 12) / 18)));
      const winX = Math.round(from + (to - from) * carry);
      const holding = at >= 9 && at < 33;
      const away = at < 9 ? 1 - ease(at / 9) : at >= 33 ? ease(Math.min(1, (at - 33) / 9)) : 0;
      const winY = holding ? 2 : 4;
      rect(winX, winY, 14, 10, false);
      rect(winX, winY, 14, 3, true);
      const hx = Math.round(winX + 4 + (side ? 1 : -1) * 0 + (22 - winX - 4) * away * 0.6);
      const hy = Math.round(8 + away * 3);
      const sprite = holding ? HAND.shut : HAND.open;
      // cut the hand out of the window, so both stay readable
      for (const pass of [0, 1]) {
        sprite.forEach((row, y) => [...row].forEach((c, x) => {
          if (c !== '#') return;
          if (pass) dot(hx + x, hy + y);
          else for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) dot(hx + x + ox, hy + y + oy, true);
        }));
      }
    };
  },
  // brick breaker, played by the paddle itself; a new wall when it is cleared
  arcade() {
    const fresh = () => Array.from({ length: 3 }, () => Array(11).fill(true));
    let wall = fresh();
    const ball = { x: 20, y: 13, vx: 1, vy: -1 };
    let pad = 18;
    return (dot, rect) => {
      for (let n = 0; n < 2; n++) {
        ball.x += ball.vx;
        ball.y += ball.vy;
        if (ball.x <= 0 || ball.x >= W - 1) { ball.vx *= -1; ball.x = Math.max(0, Math.min(W - 1, ball.x)); }
        if (ball.y <= 0) { ball.vy = 1; ball.y = 0; }
        const row = Math.floor((ball.y - 1) / 3);
        const col = Math.floor(ball.x / 4);
        if (ball.y >= 1 && wall[row]?.[col]) {
          wall[row][col] = false;
          ball.vy *= -1;
          if (!wall.some((r) => r.some(Boolean))) wall = fresh();
        }
        if (ball.y >= 17) {
          ball.vy = -1;
          ball.y = 17;
          if (Math.random() < 0.35) ball.vx *= -1; // a slice, so it never loops
        }
        if (ball.vy > 0) pad += Math.max(-2, Math.min(2, ball.x - 4 - pad));
      }
      pad = Math.max(0, Math.min(W - 9, pad));
      wall.forEach((r, y) => r.forEach((on, x) => { if (on) rect(x * 4, 1 + y * 3, 3, 2, true); }));
      rect(Math.round(pad), 18, 9, 2, true);
      dot(ball.x, ball.y); dot(Math.min(W - 1, ball.x + 1), ball.y);
    };
  },
};

export default function PixelScene({ scene }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const row = canvas.closest('.table-row');
    const render = SCENES[scene]();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let timer = 0;
    let visible = false;
    let quick = false;

    const rect = (x, y, w, h, full) => {
      ctx.fillRect(x, y, w, h);
      if (!full) ctx.clearRect(x + 1, y + 1, w - 2, h - 2);
    };
    const dot = (x, y, erase) => (erase ? ctx.clearRect(x, y, 1, 1) : ctx.fillRect(x, y, 1, 1));
    const frame = () => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = getComputedStyle(canvas).color;
      render(dot, rect);
    };
    const loop = () => {
      timer = 0;
      if (!visible || document.hidden) return;
      frame();
      timer = window.setTimeout(loop, quick ? 42 : 84);
    };
    const restart = () => { window.clearTimeout(timer); loop(); };
    const on = () => { quick = true; if (!reduced) restart(); };
    const out = () => { quick = false; };
    for (let i = 0; i < 24; i++) frame(); // start in the middle of something
    if (reduced) {
      const repaint = new MutationObserver(frame);
      repaint.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      return () => repaint.disconnect();
    }
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) restart(); });
    seen.observe(canvas);
    row?.addEventListener('pointerenter', on);
    row?.addEventListener('pointerleave', out);
    row?.addEventListener('focus', on);
    row?.addEventListener('blur', out);
    document.addEventListener('visibilitychange', restart);
    return () => {
      window.clearTimeout(timer);
      seen.disconnect();
      row?.removeEventListener('pointerenter', on);
      row?.removeEventListener('pointerleave', out);
      row?.removeEventListener('focus', on);
      row?.removeEventListener('blur', out);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [scene]);
  return <canvas ref={ref} className="pixel-scene" width={W} height={H} aria-hidden="true" />;
}
