import { useEffect, useRef } from 'react';

// Pixel-art backdrop for the games section, after The Lighten Road:
// a dark brick archive wall that only shows where a lantern lights it.
// The lantern follows a mouse pointer; holding the button flares it
// wider, the way the game's hold-to-flare does. Without a mouse it drifts.

const PX = 6; // CSS pixels per art pixel
const FPS = 30;
const LEVELS = 6;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Brick albedo, 0..1 per art pixel. Seeded so a resize keeps the same wall.
function buildWall(w, h) {
  const rand = rng(1937);
  const wall = new Float32Array(w * h);
  const ROW = 5;
  for (let row = 0; row * ROW < h; row++) {
    let x = -Math.floor(rand() * 10);
    while (x < w) {
      const bw = 9 + Math.floor(rand() * 6);
      const missing = rand() < 0.035;
      const tone = missing ? 0.03 : 0.2 + rand() * 0.14;
      for (let yy = 0; yy < ROW; yy++) {
        const y = row * ROW + yy;
        if (y >= h) break;
        for (let xx = 0; xx < bw; xx++) {
          const px = x + xx;
          if (px < 0 || px >= w) continue;
          const mortar = yy === ROW - 1 || xx === bw - 1;
          let v = mortar ? 0.05 : tone + (rand() - 0.5) * 0.06;
          if (!mortar && !missing && yy === 0) v += 0.05; // top edge catches light
          if (!mortar && rand() < 0.012) v *= 0.35; // chips and cracks
          wall[y * w + px] = v;
        }
      }
      x += bw;
    }
  }
  return wall;
}

export default function LanternWall({ hostRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return undefined;
    const ctx = canvas.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let w = 0;
    let h = 0;
    let wall = null;
    let base = null; // the unlit wall: plain black
    let frame = null;
    let raf = 0;
    let last = 0;
    let acc = 0;
    let running = false;
    let visible = false;

    const light = { x: 0, y: 0, r: 34, tx: 0, ty: 0, tr: 34 };
    let pointer = null; // art-pixel position of a mouse inside the section
    let flaring = false;
    const sparks = [];
    const t0 = performance.now();

    const shade = (v, i, x, y) => {
      const q = Math.min(LEVELS, Math.floor(v * LEVELS + BAYER[(y & 3) * 4 + (x & 3)]));
      const g = (q / LEVELS) * 150;
      const o = i * 4;
      frame.data[o] = g;
      frame.data[o + 1] = g;
      frame.data[o + 2] = g;
      frame.data[o + 3] = 255;
    };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      w = Math.max(1, Math.ceil(rect.width / PX));
      h = Math.max(1, Math.ceil(rect.height / PX));
      canvas.width = w;
      canvas.height = h;
      wall = buildWall(w, h);
      frame = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          shade(0, i, x, y);
        }
      }
      base = new Uint8ClampedArray(frame.data);
      if (!light.x) {
        light.x = light.tx = w * 0.72;
        light.y = light.ty = Math.min(h * 0.3, 60);
      }
      draw(performance.now());
    };

    const drawFlame = (fx, fy, now) => {
      const flick = Math.sin(now / 90) + Math.sin(now / 37);
      const pts = [
        [0, 0, 255], [-1, 0, 200], [1, 0, 200], [0, -1, 255], [0, 1, 170],
        [0, -2, flick > 0 ? 230 : 150], [flick > 0.8 ? 1 : -1, -2, 120],
      ];
      for (const [dx, dy, g] of pts) {
        const x = Math.round(fx) + dx;
        const y = Math.round(fy) + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const o = (y * w + x) * 4;
        frame.data[o] = g;
        frame.data[o + 1] = g;
        frame.data[o + 2] = g;
      }
    };

    const draw = (now) => {
      if (!frame) return;
      frame.data.set(base);
      const flick = 1 + Math.sin(now / 110) * 0.03 + Math.sin(now / 47) * 0.02;
      const R = light.r * flick;
      const x0 = Math.max(0, Math.floor(light.x - R));
      const x1 = Math.min(w - 1, Math.ceil(light.x + R));
      const y0 = Math.max(0, Math.floor(light.y - R));
      const y1 = Math.min(h - 1, Math.ceil(light.y + R));
      for (let y = y0; y <= y1; y++) {
        const dy = y - light.y;
        for (let x = x0; x <= x1; x++) {
          const dx = x - light.x;
          const d = Math.sqrt(dx * dx + dy * dy) / R;
          if (d >= 1) continue;
          const lit = Math.pow(1 - d, 1.7) * 2.4;
          const i = y * w + x;
          shade(Math.min(1, wall[i] * lit * 1.6), i, x, y);
        }
      }
      for (const s of sparks) {
        const x = Math.round(s.x);
        const y = Math.round(s.y);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (s.life < 0.35 && BAYER[(y & 3) * 4 + (x & 3)] > s.life / 0.35) continue;
        const o = (y * w + x) * 4;
        frame.data[o] = 230;
        frame.data[o + 1] = 230;
        frame.data[o + 2] = 230;
      }
      drawFlame(light.x, light.y, now);
      ctx.putImageData(frame, 0, 0);
    };

    const step = (dt, now) => {
      if (pointer) {
        light.tx = pointer.x;
        light.ty = pointer.y;
      } else {
        const t = (now - t0) / 1000;
        const top = Math.max(10, Math.min(h - 10, (window.innerHeight * 0.5 - host.getBoundingClientRect().top) / PX));
        light.tx = w * (0.13 + 0.09 * Math.sin(t * 0.21)); // the empty label column
        light.ty = top + Math.sin(t * 0.37) * Math.min(26, h * 0.2);
      }
      light.tr = flaring ? 62 : 34;
      const k = 1 - Math.exp(-dt * 6);
      light.x += (light.tx - light.x) * k;
      light.y += (light.ty - light.y) * k;
      light.r += (light.tr - light.r) * (1 - Math.exp(-dt * (flaring ? 5 : 2.5)));

      if (Math.random() < dt * (flaring ? 14 : 5)) {
        sparks.push({ x: light.x + (Math.random() - 0.5) * 2, y: light.y - 2, vx: (Math.random() - 0.5) * 3, vy: -6 - Math.random() * 6, life: 1 });
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += (s.vx + Math.sin((now + i * 300) / 400) * 1.5) * dt;
        s.y += s.vy * dt;
        s.life -= dt * 0.55;
        if (s.life <= 0) sparks.splice(i, 1);
      }
    };

    const loop = (now) => {
      raf = 0;
      if (!running) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;
      if (acc >= 1 / FPS) {
        step(acc, now);
        acc = 0;
        draw(now);
      }
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running || reduced || !visible || document.hidden) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const toArt = (e) => {
      const rect = host.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / PX, y: (e.clientY - rect.top) / PX };
    };
    const onMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer = toArt(e);
    };
    const onLeave = () => {
      pointer = null;
      flaring = false;
    };
    const onDown = (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (e.target.closest('a, button, input, textarea')) return;
      pointer = toArt(e);
      flaring = true;
    };
    const onUp = () => {
      flaring = false;
    };

    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);

    const ro = new ResizeObserver(resize);
    ro.observe(host);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(host);
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
    };
  }, [hostRef]);

  return <canvas ref={canvasRef} className="lantern-wall" aria-hidden="true" />;
}
