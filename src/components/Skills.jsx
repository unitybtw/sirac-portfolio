import { useEffect, useRef, useState } from 'react';
import { makeBody, simulate } from '../lib/boxes';

// The skills list is a scene in play mode. The words drop into their places when
// the section arrives; press Play and each one becomes a rigidbody with its
// collider drawn round it, to pick up and throw. Stop puts the scene back the
// way it was, as the Unity editor does.

const GROUPS = [
  { id: 'games', en: 'Games', tr: 'Oyun', items: ['Unity 3D', 'C#', 'URP', 'Blender'] },
  { id: 'software', en: 'Software', tr: 'Yazılım', items: ['TypeScript', 'React', 'Electron', 'Swift'] },
  { id: 'web', en: 'Web and graphics', tr: 'Web ve grafik', items: ['WebGPU', 'WebGL', 'WebAssembly', 'Vite'] },
];
const PAD_X = 9;
const PAD_Y = 3;

export default function Skills({ tr }) {
  const ref = useRef(null);
  const api = useRef(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const host = ref.current;
    const words = [...host.querySelectorAll('.skill')];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let mode = 'rest'; // rest | waiting | home | play
    let raf = 0;
    let last = 0;
    let lastScroll = 0;
    let world = null;
    // how far each word is from its place in the list
    const off = words.map(() => ({ x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0, hold: 0 }));

    const paint = (i, x, y, a) => { words[i].style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${a.toFixed(4)}rad)`; };
    const wake = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    function tick(now) {
      raf = 0;
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (mode === 'play') {
        const asleep = simulate(world, dt);
        world.bodies.forEach((b, i) => paint(i, b.x - b.hx, b.y - b.hy, b.a));
        if (!asleep) raf = requestAnimationFrame(tick);
        return;
      }
      if (mode !== 'home') return;
      let busy = false;
      const steps = Math.max(1, Math.round(dt / 0.008));
      off.forEach((o, i) => {
        if (o.hold > 0) { o.hold -= dt; busy = true; return; }
        if (words[i].style.opacity) words[i].style.opacity = '';
        for (let n = 0; n < steps; n++) {
          const h = dt / steps;
          o.vx += (-o.x * 210 - o.vx * 19) * h; o.x += o.vx * h;
          o.vy += (-o.y * 210 - o.vy * 17) * h; o.y += o.vy * h;
          o.va += (-o.a * 190 - o.va * 13) * h; o.a += o.va * h;
        }
        const moving = Math.abs(o.x) + Math.abs(o.y) > 0.15 || Math.abs(o.a) > 0.002 || Math.abs(o.vx) + Math.abs(o.vy) > 4;
        if (moving) { busy = true; paint(i, o.x, o.y, o.a); } else words[i].style.transform = '';
      });
      if (busy) raf = requestAnimationFrame(tick);
      else mode = 'rest';
    }

    const play = () => {
      for (const w of words) { w.style.transform = ''; w.style.opacity = ''; }
      const box = host.getBoundingClientRect();
      world = {
        room: { left: 0, right: box.width, top: -Math.min(420, box.height * 2.2), bottom: box.height },
        grab: null,
        bodies: words.map((w) => {
          const r = w.getBoundingClientRect();
          const x = r.left - box.left + r.width / 2;
          const y = r.top - box.top + r.height / 2;
          const b = makeBody({ x, y, w: r.width + PAD_X * 2, h: r.height + PAD_Y * 2 });
          return Object.assign(b, { hx: x, hy: y, vx: (Math.random() - 0.5) * 420, vy: -380 - Math.random() * 420, va: (Math.random() - 0.5) * 7 });
        }),
      };
      mode = 'play';
      lastScroll = window.scrollY;
      wake();
    };
    const stop = () => {
      if (mode !== 'play') return;
      world.bodies.forEach((b, i) => {
        // unwind whole turns, so nothing spins on the way back
        const a = Math.atan2(Math.sin(b.a), Math.cos(b.a));
        Object.assign(off[i], { x: b.x - b.hx, y: b.y - b.hy, a, vx: 0, vy: 0, va: 0, hold: 0 });
        if (reduced.matches) words[i].style.transform = '';
      });
      world = null;
      mode = reduced.matches ? 'rest' : 'home';
      wake();
    };
    api.current = { play, stop };

    // ── throwing ──
    const local = (e) => {
      const box = host.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const down = (e) => {
      const i = words.indexOf(e.target.closest?.('.skill'));
      if (mode !== 'play' || i < 0 || e.button) return;
      e.preventDefault();
      const p = local(e);
      const body = world.bodies[i];
      const dx = p.x - body.x;
      const dy = p.y - body.y;
      const c = Math.cos(-body.a);
      const s = Math.sin(-body.a);
      world.grab = { body, x: p.x, y: p.y, lx: dx * c - dy * s, ly: dx * s + dy * c, id: e.pointerId };
      host.setPointerCapture(e.pointerId);
      host.classList.add('is-holding');
      wake();
    };
    const move = (e) => {
      if (!world?.grab || e.pointerId !== world.grab.id) return;
      Object.assign(world.grab, local(e));
      wake();
    };
    const up = (e) => {
      host.classList.remove('is-holding');
      if (!world?.grab || e.pointerId !== world.grab.id) return;
      for (const b of world.bodies) b.rest = 0;
      world.grab = null;
      wake();
    };
    // the page is the room: jerk it and everything in it is thrown about
    const scroll = () => {
      const d = window.scrollY - lastScroll;
      lastScroll = window.scrollY;
      if (mode !== 'play' || Math.abs(d) < 6) return;
      for (const b of world.bodies) {
        b.vy -= Math.max(-90, Math.min(90, d)) * 5 * (0.6 + Math.random() * 0.8);
        b.va += (Math.random() - 0.5) * Math.min(3, Math.abs(d) / 20);
        b.rest = 0;
      }
      wake();
    };
    const end = () => { if (mode === 'play') setPlaying(false); };
    const visibility = () => { if (!document.hidden && mode !== 'rest') wake(); };
    let width = window.innerWidth;
    const resize = () => { if (window.innerWidth !== width) { width = window.innerWidth; end(); } };

    host.addEventListener('pointerdown', down);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    // a fight needs the page the way it was laid out
    const fight = new MutationObserver(() => { if (document.documentElement.classList.contains('is-fighting')) end(); });
    fight.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    // the first arrival: the words fall in, unless they were already on screen
    const seen = new IntersectionObserver(([entry]) => {
      if (mode === 'waiting' && entry.isIntersecting) {
        mode = 'home';
        wake();
        seen.disconnect();
      }
    }, { threshold: 0.25 });
    if (!reduced.matches && host.getBoundingClientRect().top > window.innerHeight) {
      mode = 'waiting';
      words.forEach((w, i) => {
        Object.assign(off[i], { x: (Math.random() - 0.5) * 60, y: -150 - Math.random() * 90, a: (Math.random() - 0.5) * 1.6, hold: (3 - (i % 4)) * 0.09 + Math.floor(i / 4) * 0.05 });
        w.style.opacity = '0';
      });
    }
    seen.observe(host);
    const left = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) end(); }, { rootMargin: '300px 0px' });
    left.observe(host);

    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      left.disconnect();
      fight.disconnect();
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', up);
      host.removeEventListener('pointercancel', up);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
      for (const w of words) { w.style.transform = ''; w.style.opacity = ''; }
    };
  }, []);

  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (playing) api.current?.play();
    else api.current?.stop();
  }, [playing]);

  return (
    <>
      <div ref={ref} className={`skills${playing ? ' is-playing' : ''}`}>
        {GROUPS.map((g) => (
          <div key={g.id}>
            <h3 className="skills-title">{tr ? g.tr : g.en}</h3>
            <ul>{g.items.map((s) => <li key={s}><span className="skill">{s}</span></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="skills-bar">
        <button type="button" className="play" aria-pressed={playing} onClick={() => setPlaying((v) => !v)}>
          <span className="play-icon" aria-hidden="true" />
          {playing ? (tr ? 'Durdur' : 'Stop') : (tr ? 'Oynat' : 'Play')}
        </button>
        <p className="skills-hint">
          {playing
            ? (tr ? 'Bir kelimeyi tut ve fırlat. Sayfayı kaydırınca sarsılırlar.' : 'Pick up a word and throw it. Scrolling shakes them.')
            : (tr ? 'Bu listenin fiziği var.' : 'This list has physics.')}
        </p>
      </div>
    </>
  );
}
