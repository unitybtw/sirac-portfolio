import { useEffect, useRef, useState } from 'react';

// A game's cover in the dark. The cursor carries the lantern: inside its light,
// with the same dithered edge as the wall behind, the cover gives way to the
// game itself, in colour. A click (or Enter, or a tap) lights the whole picture.

const CELL = 5; // css px of one dither cell
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const POOL = 0.2; // radius of the light, as a share of the picture's width
const EDGE = 0.09;

export default function LanternCover({ cover, shot, name, width, height, pixel, tr }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const wakeRef = useRef(() => {});
  const litRef = useRef(false);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    litRef.current = lit;
    wakeRef.current();
  }, [lit]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const mask = document.createElement('canvas');
    const maskCtx = mask.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let picture = null;
    let bits = null;
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let inside = false;
    const light = { x: 0, y: 0, tx: 0, ty: 0, r: 0 };

    const load = () => {
      if (picture) return;
      picture = new Image();
      picture.decoding = 'async';
      picture.onload = wake;
      picture.src = shot || cover;
    };
    const size = () => {
      w = host.clientWidth;
      h = host.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      mask.width = Math.max(1, Math.ceil(w / CELL));
      mask.height = Math.max(1, Math.ceil(h / CELL));
      bits = maskCtx.createImageData(mask.width, mask.height);
      if (!inside) { light.x = light.tx = w / 2; light.y = light.ty = h / 2; }
      wake();
    };

    const draw = () => {
      const cw = canvas.width;
      const ch = canvas.height;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, cw, ch);
      if (light.r <= 0.5 || !picture?.complete || !picture.naturalWidth) return;
      const edge = EDGE * w;
      for (let y = 0, i = 3; y < mask.height; y++) {
        for (let x = 0; x < mask.width; x++, i += 4) {
          const d = Math.hypot((x + 0.5) * CELL - light.x, (y + 0.5) * CELL - light.y);
          bits.data[i] = (light.r - d) / edge > BAYER[(y & 3) * 4 + (x & 3)] ? 255 : 0;
        }
      }
      maskCtx.putImageData(bits, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(mask, 0, 0, mask.width * CELL * (cw / w), mask.height * CELL * (ch / h));
      ctx.globalCompositeOperation = 'source-in';
      ctx.imageSmoothingEnabled = !(pixel && !shot);
      // the same crop as object-fit: cover
      const k = Math.max(cw / picture.naturalWidth, ch / picture.naturalHeight);
      const pw = picture.naturalWidth * k;
      const ph = picture.naturalHeight * k;
      ctx.drawImage(picture, (cw - pw) / 2, (ch - ph) / 2, pw, ph);
    };

    const goal = () => (litRef.current ? Math.hypot(w, h) + EDGE * w : inside ? POOL * w : 0);
    const tick = (now) => {
      raf = 0;
      const dt = reduced.matches ? 1 : Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = goal();
      light.x += (light.tx - light.x) * (1 - Math.exp(-dt * 16));
      light.y += (light.ty - light.y) * (1 - Math.exp(-dt * 16));
      light.r += (target - light.r) * (1 - Math.exp(-dt * (litRef.current ? 5 : 9)));
      const moving = Math.abs(target - light.r) > 0.6 || Math.hypot(light.tx - light.x, light.ty - light.y) > 0.4;
      if (!moving) { light.r = target; light.x = light.tx; light.y = light.ty; }
      draw();
      if (moving && !reduced.matches) raf = requestAnimationFrame(tick);
    };
    function wake() {
      if (litRef.current) load();
      if (!raf && w) { last = performance.now(); raf = requestAnimationFrame(tick); }
    }
    wakeRef.current = wake;

    const at = (e) => {
      const r = host.getBoundingClientRect();
      light.tx = e.clientX - r.left;
      light.ty = e.clientY - r.top;
    };
    const onEnter = (e) => {
      if (e.pointerType === 'touch') return;
      load();
      at(e);
      if (light.r < 1) { light.x = light.tx; light.y = light.ty; } // the light opens where the cursor came in
      inside = true;
      wake();
    };
    const onMove = (e) => { if (inside) { at(e); wake(); } };
    const onLeave = () => { inside = false; wake(); };
    const onDown = (e) => { at(e); if (light.r < 1) { light.x = light.tx; light.y = light.ty; } };

    const ro = new ResizeObserver(size);
    ro.observe(host);
    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('pointerdown', onDown);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (picture) picture.onload = null;
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('pointerdown', onDown);
    };
  }, [cover, shot, pixel]);

  const label = shot
    ? (tr ? `${name}: oyun içi görüntüyü göster` : `${name}: show the game itself`)
    : (tr ? `${name}: kapağı renkli göster` : `${name}: show the cover in colour`);
  return (
    <div ref={hostRef} className={`project-media lantern-cover${pixel ? ' is-pixel' : ''}`}>
      <img src={cover} alt={name} width={width} height={height} loading="lazy" decoding="async" />
      <canvas ref={canvasRef} aria-hidden="true" />
      <button type="button" aria-pressed={lit} aria-label={label} onClick={() => setLit((v) => !v)} />
    </div>
  );
}
