import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { createAtlasLoader } from '../utils/atlasLoader';
import runFloor from '../data/miniCompanionRunFloor.json';
import { seatedFrameAt, departureTimeFor } from '../utils/miniSiracTiming';

const PLATES = {
  sit: { file: 'sit-phone-hd.webp?v=2', width: 201, height: 240 },
  run: { file: 'stand-run-hd.webp?v=2', width: 201, height: 240 },
};

// Real Flow footage; the invisible ledge is anchored to the portrait's top edge.
// he scrolls his phone on the portrait a while before he gets up and runs off
const LINGER = 20;
const PAD = 3; // room for the rim of light

export default function MiniSiracCompanions() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const portrait = document.querySelector('[data-ascii-target="portrait"]');
    if (!portrait || !ctx) return;
    const images = {};
    const removed = new Set();
    let hitTargets = [];
    const grabbed = ({ detail }) => { removed.add(detail.id); rectDirty = true; wake(); };
    let disposed = false;
    let raf = 0;
    let lastTime = 0;
    let introPose = null;
    let seatedTime = 0;
    let heroVisible = false;
    let heroReady = false;
    let heroDone = false;
    let departureTime = Infinity;
    let dpr = 1;
    let lastDrawKey = '';
    let lastTargetsKey = '';
    let drawn = '';
    let stageOpen = false;
    let curtainOpen = false;
    let rectDirty = true;
    let portraitRect = null;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // The canvas is only as big as he is and lies on the page, not on the window: it scrolls
    // with the portrait by itself, even while a phone scrolls ahead of the script.
    const draw = (pose) => {
      const show = pose && images[pose.name];
      canvas.style.display = show ? 'block' : 'none';
      if (!show) { drawn = ''; return; }
      canvas.style.position = 'absolute';
      const { name, frame, x, y, height } = pose;
      const img = images[name];
      const cfg = PLATES[name];
      const cw = img.naturalWidth ? img.naturalWidth / 16 : cfg.width;
      const ch = img.naturalHeight ? img.naturalHeight / 8 : cfg.height;
      const width = cw / ch * height;
      canvas.style.transform = `translate3d(${Math.round(x + (window.scrollX || 0)) - PAD}px, ${Math.round(y + (window.scrollY || 0)) - PAD}px, 0)`;
      // cut off at the page's edge, so running out never makes the page wider
      const w = Math.min(Math.ceil(width) + PAD * 2, (document.documentElement?.clientWidth || innerWidth) - Math.round(x) + PAD);
      if (w <= 0) { canvas.style.display = 'none'; drawn = ''; return; }
      const h = Math.ceil(height) + PAD * 2;
      const key = `${name}:${frame}:${w}:${h}:${dpr}`;
      if (key === drawn) return;
      drawn = key;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      canvas.dataset.portraitPlate = name;
      canvas.dataset.portraitFrame = String(frame);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, frame % 16 * cw, Math.floor(frame / 16) * ch, cw, ch, PAD, PAD, width, height);
    };
    const computePortraitTarget = (name, x, y, height) => {
      const cfg = PLATES[name];
      const width = cfg.width / cfg.height * height;
      return { id: 'portrait-companion', left: x + width * .2, right: x + width * .8, top: y + height * .06, bottom: y + height * .98, height };
    };
    const wake = () => {
      if (!raf && !disposed && !document.hidden) raf = requestAnimationFrame(tick);
    };
    const loader = createAtlasLoader({
      files: Object.fromEntries(Object.entries(PLATES).map(([name, plate]) => [name, plate.file])),
      baseURL: import.meta.env.BASE_URL,
      small: window.matchMedia('(max-width: 768px)').matches,
      onLoad: (name, image) => {
        images[name] = image;
        if (name === 'run' && heroReady) departureTime = departureTimeFor(seatedTime + LINGER);
        lastDrawKey = '';
        wake();
      },
    });
    const load = name => loader.load(name);
    let headerBottom = 0;
    const measureHeader = () => { headerBottom = document.querySelector('header.header')?.getBoundingClientRect().bottom || 0; };
    const resize = () => {
      measureHeader();
      dpr = Math.min(devicePixelRatio || 1, 2);
      rectDirty = true;
      lastDrawKey = '';
      wake();
    };
    const ready = () => {
      introPose = null;
      rectDirty = true;
      if (!heroReady) { heroReady = true; departureTime = departureTimeFor(seatedTime + LINGER); }
      lastDrawKey = '';
      wake();
    };
    const reset = () => {
      loader.retryFailed();
      removed.clear();
      introPose = null;
      seatedTime = 0;
      heroReady = false;
      heroDone = false;
      departureTime = Infinity;
      rectDirty = true;
      lastDrawKey = '';
      wake();
    };
    const followPortrait = ({ detail }) => {
      introPose = detail;
      if (detail.visible) load('sit');
      if (detail.settled && !heroReady) {
        heroReady = true;
        departureTime = departureTimeFor(seatedTime + LINGER);
      }
      wake();
    };
    const checkStage = () => {
      stageOpen = Boolean(document.querySelector('.mini-crew-stage'));
      curtainOpen = Boolean(document.querySelector('.mini-crew-curtain'));
      canvas.style.zIndex = stageOpen ? '99985' : '40'; // under the header, over the page
      if (!stageOpen && !curtainOpen) ready();
    };
    const onScroll = () => { rectDirty = true; wake(); };
    const visibility = () => { lastTime = 0; rectDirty = true; wake(); };
    function tick(now) {
      raf = 0;
      if (disposed || document.hidden) { lastTime = 0; return; }
      const delta = lastTime ? Math.min((now - lastTime) / 1000, 0.12) : 0;
      lastTime = now;
      const onPortrait = !removed.has('portrait-companion') && (introPose ? introPose.visible && introPose.left + introPose.width * 0.68 < innerWidth + 40 : heroVisible);
      if (onPortrait && images.sit && !motion.matches) seatedTime += delta;
      // the running footage is only needed when he gets up: fetch it well before that, not on page load
      if (seatedTime > LINGER / 2) load('run');

      if (rectDirty) {
        portraitRect = onPortrait ? portrait.getBoundingClientRect() : null;
        rectDirty = false;
      }

      let pDraw = null;
      if (onPortrait && (heroReady || introPose) && images.sit && !heroDone) {
        const rect = introPose || portraitRect || portrait.getBoundingClientRect();
        // small enough that, with the page at the top, his head clears the fixed header
        // (the footage's seat is at 0.62 of the frame, the top of his head at 0.10)
        const room = rect.top + (window.scrollY || 0) - headerBottom - 8;
        const height = Math.round(Math.max(56, Math.min(innerWidth <= 768 ? 72 : 148, room / 0.52)));
        const width = 134 / 160 * height;
        const seatX = rect.left + rect.width * 0.68;
        const x = seatX - width * 0.25;
        const y = rect.top - height * (448 / 720);
        if (motion.matches || !heroReady || !images.run || seatedTime < departureTime) {
          pDraw = { name: 'sit', frame: motion.matches ? 40 : seatedFrameAt(seatedTime), x, y, height };
        } else {
          const running = seatedTime - departureTime;
          const frame = running < 8 ? Math.min(127, Math.floor(running * 16)) : 92 + Math.floor((running - 8) * 16 % 28);
          const distance = Math.max(0, running - 67 / 16) * height * 0.62;
          const rise = Math.min(1, Math.max(0, (running - 2) / 2)) * height * 0.35;
          const runY = running >= 67 / 16 ? rect.top - runFloor[frame] * height : y - rise;
          if (x + distance > innerWidth + width) heroDone = true;
          else pDraw = { name: 'run', frame, x: x + distance, y: runY, height };
        }
      }

      const nextTargets = [];
      if (pDraw) nextTargets.push(computePortraitTarget(pDraw.name, pDraw.x, pDraw.y, pDraw.height));
      const drawKey = `${stageOpen ? 1 : 0}|${pDraw ? `${pDraw.name}:${pDraw.frame}:${Math.round(pDraw.x)}:${Math.round(pDraw.y + (window.scrollY || 0))}:${pDraw.height}` : ''}`;

      if (drawKey !== lastDrawKey) {
        lastDrawKey = drawKey;
        draw(pDraw);
      }

      hitTargets = nextTargets;
      const targetsKey = nextTargets.map(t => `${t.id}:${Math.round(t.left)},${Math.round(t.top)}`).join('|');
      if (targetsKey !== lastTargetsKey || !canvas.dataset.siracTargets) {
        lastTargetsKey = targetsKey;
        canvas.dataset.siracTargets = JSON.stringify(hitTargets);
        window.dispatchEvent(new CustomEvent('mini-sirac-targets', { detail: { source: 'companions', targets: hitTargets } }));
      }

      if (!motion.matches && onPortrait && (heroReady || introPose) && images.sit && !heroDone) wake();
      else lastTime = 0;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        heroVisible = entry.isIntersecting;
        if (heroVisible) load('sit');
      }
      rectDirty = true;
      lastTime = 0;
      wake();
    });
    observer.observe(portrait);
    const mutations = new MutationObserver(() => { rectDirty = true; checkStage(); wake(); });
    mutations.observe(document.body, { childList: true });
    window.addEventListener('mini-sirac-grabbed', grabbed);
    window.addEventListener('mini-sirac-start', reset);
    window.addEventListener('mini-sirac-ready', ready);
    window.addEventListener('mini-sirac-portrait-pose', followPortrait);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', wake);
    resize();
    checkStage();
    return () => {
      disposed = true;
      loader.dispose();
      cancelAnimationFrame(raf);
      observer.disconnect();
      mutations.disconnect();
      window.dispatchEvent(new CustomEvent('mini-sirac-targets', { detail: { source: 'companions', targets: [] } }));
      window.removeEventListener('mini-sirac-grabbed', grabbed);
      window.removeEventListener('mini-sirac-start', reset);
      window.removeEventListener('mini-sirac-ready', ready);
      window.removeEventListener('mini-sirac-portrait-pose', followPortrait);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', wake);
    };
  }, []);
  return createPortal(<canvas ref={canvasRef} className="mini-sirac-companions" aria-hidden="true" />, document.body);
}
