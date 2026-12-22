import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { createAtlasLoader } from '../utils/atlasLoader';
import contacts from '../data/miniCrewContacts.json';

// The section crew: the first time a section scrolls into view, a tiny Siraç
// brings its label in from the left edge. Some carry it overhead, some push it
// along with both palms. He sets it down where it belongs, lowers his arms,
// turns, and walks back out. Grab him on the way (MiniSiracDrag) and the
// label drops into place by itself.
//
// Labels already on screen when the page opens are left alone: only labels
// the visitor scrolls to are taken away beforehand, so nothing pops.

const POSES = {
  carry: { file: 'carry.webp', cycle: [59, 96], stride: 0.24 },
  push: { file: 'push.webp', cycle: [82, 116], stride: 0.39 },
  carryRelease: { file: 'carry-release.webp', cycle: [89, 122], walkStart: 68, stride: 0.26 },
  pushRelease: { file: 'push-release.webp', cycle: [74, 106], walkStart: 58, stride: 0.35 },
};
const COLS = 12;
const RELEASE = { carry: 'carryRelease', push: 'pushRelease' };
// contact rows: [handX, handY, shoeX, floorY, bodyX, headY], as fractions of the frame
const HAND_X = 0;
const HAND_Y = 1;
const FLOOR = 3;
const BODY_X = 4;
const HEAD = 5;

const frameFor = (pose, dist, height) => {
  const { cycle, stride } = POSES[pose];
  const len = cycle[1] - cycle[0];
  return cycle[0] + (Math.floor((dist / (height * stride)) * len) % len);
};

export default function MiniSiracCrew() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!ctx) return undefined;
    const root = document.documentElement;
    const images = {};
    const jobs = [];
    const state = new Map(); // label -> 'ready' | 'away' | 'done'
    let disposed = false;
    let raf = 0;
    let last = 0;
    let dpr = 1;
    let shown = false;
    let lastTargets = '';
    let jobId = 0;
    let poseTurn = 0;
    let fetched = false;
    const waits = new Map();
    const timers = new Set();

    const loader = createAtlasLoader({
      files: Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, v.file])),
      baseURL: import.meta.env.BASE_URL,
      small: window.matchMedia('(max-width: 768px)').matches,
      onLoad: (name, image) => { images[name] = image; },
    });
    const ready = () => Object.keys(POSES).every((k) => images[k]);
    const fighting = () => root.classList.contains('is-fighting');
    const sizeNow = () => (window.innerWidth <= 768 ? 50 : 84);

    // plain heading labels only: the games label sits on the black lantern wall with its hint
    const labels = [...document.querySelectorAll('h2.section-label')].filter((el) => el.getClientRects().length);
    // what was already in view when the page opened is never taken away
    for (const el of labels) state.set(el, el.getBoundingClientRect().top < window.innerHeight ? 'done' : 'ready');

    const home = (el) => {
      el.style.transform = '';
      el.style.transition = '';
      delete el.dataset.crew;
    };
    // the words themselves, not the grid cell the label spans
    const ink = (el) => {
      const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()) || el;
      const range = document.createRange();
      range.selectNodeContents(text);
      const r = range.getBoundingClientRect();
      return r.width ? r : el.getBoundingClientRect();
    };
    const awayOffset = (el, height) => -(ink(el).right + height * 0.9);
    const takeAway = (el) => {
      if (state.get(el) !== 'ready' || !fetched || reduced.matches || fighting()) return;
      state.set(el, 'away');
      const shift = awayOffset(el, sizeNow());
      el.dataset.crew = shift.toFixed(1);
      el.style.transform = `translateX(${shift.toFixed(1)}px)`;
    };
    const start = (el) => {
      // reached without being taken away first (a menu jump, a fast flick): it stays put,
      // because snatching a label the visitor is already looking at would read as a glitch
      if (state.get(el) === 'ready') { state.set(el, 'done'); return; }
      if (state.get(el) !== 'away') return;
      // the footage may still be on its way: give it a moment before the label just drops in
      if (!ready() && !reduced.matches && !fighting()) {
        const tries = (waits.get(el) || 0) + 1;
        waits.set(el, tries);
        if (tries <= 25) {
          timers.add(window.setTimeout(() => start(el), 100));
          return;
        }
        state.set(el, 'done');
        drop(el);
        return;
      }
      state.set(el, 'done');
      if (!ready() || reduced.matches || fighting()) {
        home(el);
        return;
      }
      const height = sizeNow();
      const pose = poseTurn++ % 2 ? 'push' : 'carry';
      const off = parseFloat(el.dataset.crew) || awayOffset(el, height);
      jobs.push({ id: `crew-${++jobId}`, el, pose, height, off, lastShift: off, lastLift: 0, dist: 0, phase: 'bring', time: 0, x: 0, ground: 0 });
      wake();
    };
    // let a label fall into place on its own (its carrier was picked up, or the fight began)
    const drop = (el) => {
      el.style.transition = 'transform 0.5s cubic-bezier(0.3, 1.5, 0.5, 1)';
      el.style.transform = '';
      window.setTimeout(() => { if (!disposed) home(el); }, 520);
    };

    const sprite = (pose, frame, x, ground, height, facingRight) => {
      const img = images[pose];
      const fw = img.naturalWidth / COLS;
      const fh = img.naturalHeight / COLS;
      const width = (fw / fh) * height;
      const row = contacts[pose][frame];
      // the footage faces right while bringing, left once released
      const native = pose === 'carry' || pose === 'push';
      const flip = facingRight !== native;
      ctx.save();
      ctx.translate(x, ground - row[FLOOR] * height);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(img, (frame % COLS) * fw, Math.floor(frame / COLS) * fh, fw, fh, -row[BODY_X] * width, 0, width, height);
      ctx.restore();
      return { width, top: ground - (row[FLOOR] - row[HEAD]) * height };
    };

    function wake() {
      if (!raf && !disposed && !document.hidden) raf = requestAnimationFrame(tick);
    }

    function tick(now) {
      raf = 0;
      if (disposed) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
      last = now;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (jobs.length) {
        // they only cross the label column, so the layer need not span the window
        const reach = Math.min(window.innerWidth, Math.ceil(Math.max(...jobs.map((j) => ink(j.el).right - j.lastShift + j.height * 1.5)) / 40) * 40);
        // and it lies on the page around their labels, so it scrolls with them
        const sy = window.scrollY;
        const spots = jobs.map((j) => { const r = ink(j.el); return { t: r.top + sy - j.height * 2, b: r.bottom + sy + j.height * 2 }; });
        const top = Math.max(0, Math.floor(Math.min(...spots.map((q) => q.t)) / 40) * 40);
        const bottom = Math.min(root.scrollHeight, Math.ceil(Math.max(...spots.map((q) => q.b)) / 40) * 40);
        if (!shown || ratio !== dpr || canvas.width !== Math.round(reach * ratio) || canvas.height !== Math.round((bottom - top) * ratio)) {
          dpr = ratio;
          canvas.style.display = 'block';
          canvas.style.width = `${reach}px`;
          canvas.width = Math.round(reach * dpr);
          canvas.height = Math.round((bottom - top) * dpr);
          canvas.style.height = `${bottom - top}px`;
          shown = true;
        }
        canvas.style.top = `${top}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, reach, bottom - top);
        ctx.translate(0, sy - top); // below, everything is measured from the window
      }
      const targets = [];
      const stop = fighting();
      for (let i = jobs.length - 1; i >= 0; i--) {
        const job = jobs[i];
        const { el, pose, height } = job;
        if (stop) {
          drop(el);
          jobs.splice(i, 1);
          continue;
        }
        const r = ink(el);
        // scrolled far away from it: nobody is watching, so the label is simply home
        if (r.bottom < -200 || r.top > window.innerHeight + 200) {
          home(el);
          jobs.splice(i, 1);
          continue;
        }
        const rest = r.left - job.lastShift; // where it sits at home
        const neutral = contacts[pose][POSES[pose].cycle[0]];
        const width = (images[pose].naturalWidth / images[pose].naturalHeight) * height;
        if (job.phase === 'bring') {
          // brisker than the footage's own pace, so a label does not keep you waiting
          const speed = height * 0.95;
          const step = Math.min(-job.off, speed * dt);
          job.off += step;
          job.dist += step;
          const frame = frameFor(pose, job.dist, height);
          const row = contacts[pose][frame];
          let handX;
          let lift = 0;
          if (pose === 'carry') {
            // overhead, under the middle of the label; it rises and falls with his hands
            handX = rest + Math.min(r.width / 2, 40) + job.off;
            lift = height * ((row[HAND_Y] - row[FLOOR]) - (neutral[HAND_Y] - neutral[FLOOR]));
            job.ground = r.bottom - job.lastLift + (neutral[FLOOR] - neutral[HAND_Y]) * height;
          } else {
            // palms on its left edge, at the height of the words
            handX = rest + job.off;
            job.ground = r.top + r.height * 0.55 + (neutral[FLOOR] - neutral[HAND_Y]) * height;
          }
          job.x = handX - (neutral[HAND_X] - neutral[BODY_X]) * width;
          job.lastShift = job.off;
          job.lastLift = lift;
          el.style.transform = `translate(${job.off.toFixed(1)}px, ${lift.toFixed(1)}px)`;
          const s = sprite(pose, frame, job.x, job.ground, height, true);
          targets.push({ id: job.id, left: job.x - s.width * 0.3, right: job.x + s.width * 0.3, top: s.top, bottom: job.ground, height });
          if (job.off >= -0.01) {
            home(el);
            job.lastShift = 0;
            job.lastLift = 0;
            job.phase = 'leave';
            job.time = 0;
            job.dist = 0;
            job.anchor = job.ground - r.top; // keep his feet where they were as the page scrolls
          }
          continue;
        }
        // set down, arms lowered, a half turn, then off the way he came
        const rel = RELEASE[pose];
        const cfg = POSES[rel];
        job.time += dt;
        const turnTime = cfg.walkStart / 24;
        let frame;
        if (job.time < turnTime) frame = Math.min(cfg.walkStart, Math.floor(job.time * 24));
        else {
          const step = height * 0.8 * dt;
          job.x -= step;
          job.dist += step;
          frame = frameFor(rel, job.dist, height);
        }
        job.ground = r.top + job.anchor;
        const s = sprite(rel, frame, job.x, job.ground, height, false);
        targets.push({ id: job.id, left: job.x - s.width * 0.3, right: job.x + s.width * 0.3, top: s.top, bottom: job.ground, height });
        if (job.x < -s.width) jobs.splice(i, 1);
      }

      const key = targets.map((t) => `${t.id}:${Math.round(t.left)},${Math.round(t.top)}`).join('|');
      if (key !== lastTargets) {
        lastTargets = key;
        window.dispatchEvent(new CustomEvent('mini-sirac-targets', { detail: { source: 'sections', targets } }));
      }
      if (jobs.length) wake();
      else {
        last = 0;
        if (shown) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.width = 1;
          canvas.height = 1;
          canvas.style.display = 'none';
          shown = false;
        }
      }
    }

    // picked up by the visitor: he is theirs now, and the label finds its own way home
    const grabbed = ({ detail }) => {
      const i = jobs.findIndex((j) => j.id === detail.id);
      if (i < 0) return;
      const [job] = jobs.splice(i, 1);
      if (job.phase === 'bring') drop(job.el);
      wake();
    };

    // taken away a little before it comes into view, brought in once it is well inside
    const before = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && e.boundingClientRect.top > window.innerHeight) takeAway(e.target);
        // scrolled straight past it before he could start: put it back, never leave a hole
        else if (!e.isIntersecting && e.boundingClientRect.bottom <= 0 && state.get(e.target) === 'away') {
          state.set(e.target, 'done');
          home(e.target);
        }
      }
    }, { rootMargin: '0px 0px 60% 0px' });
    const inView = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) start(e.target);
    }, { rootMargin: '0px 0px -18% 0px' });
    for (const el of labels) {
      if (state.get(el) === 'done') continue;
      before.observe(el);
      inView.observe(el);
    }
    // ~2 MB of footage, so not on page load: on the first scroll (every label still waiting
    // is at least a screen away then) or once the page has been quiet for a while
    const fetchAll = () => {
      if (fetched || disposed) return;
      fetched = true;
      window.removeEventListener('scroll', fetchAll);
      for (const k of Object.keys(POSES)) loader.load(k);
      // labels that were already waiting just below the fold when the page opened
      for (const [el, v] of state) {
        if (v !== 'ready') continue;
        const top = el.getBoundingClientRect().top;
        if (top > window.innerHeight && top < window.innerHeight * 1.6) takeAway(el);
      }
    };
    const pending = [...state.values()].some((v) => v === 'ready');
    if (pending) window.addEventListener('scroll', fetchAll, { passive: true });
    const idle = pending ? window.setTimeout(fetchAll, 6000) : 0;
    const visibility = () => { last = 0; wake(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('mini-sirac-grabbed', grabbed);

    return () => {
      disposed = true;
      window.clearTimeout(idle);
      for (const t of timers) window.clearTimeout(t);
      window.removeEventListener('scroll', fetchAll);
      cancelAnimationFrame(raf);
      before.disconnect();
      inView.disconnect();
      loader.dispose();
      for (const el of labels) home(el);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('mini-sirac-grabbed', grabbed);
      window.dispatchEvent(new CustomEvent('mini-sirac-targets', { detail: { source: 'sections', targets: [] } }));
    };
  }, []);

  return createPortal(<canvas ref={ref} className="mini-sirac-layer" width="1" height="1" aria-hidden="true" />, document.body);
}
