import { useEffect, useRef, useState } from 'react';

// Hero portrait with three renderings of the same photo:
// the photo itself, dithered pixel art, and ASCII characters.
// Pixel and ASCII are computed in the browser from the local portrait file.

const PIXEL_STEPS = [10, 20, 40, 80]; // columns per step while the pixel view resolves
const ASCII_COLS = 96;
const ASCII_ROWS = 72;
const CHAR_W = 0.6; // monospace advance in em
const RAMP = ' .:-=+*#%@'; // light to dense
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// Grey values 0..1 for the photo sampled at cols × rows, stretched to full contrast.
function sample(img, cols, rows) {
  const c = document.createElement('canvas');
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cols, rows);
  const { data } = ctx.getImageData(0, 0, cols, rows);
  const lum = new Float32Array(cols * rows);
  for (let i = 0; i < lum.length; i++) {
    lum[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
  }
  const sorted = Array.from(lum).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)];
  const hi = sorted[Math.floor(sorted.length * 0.98)];
  for (let i = 0; i < lum.length; i++) {
    // gamma below 1 lifts the mid tones, where the face sits
    lum[i] = Math.pow(Math.min(1, Math.max(0, (lum[i] - lo) / Math.max(0.01, hi - lo))), 0.8);
  }
  return lum;
}

function drawPixels(canvas, img, cols) {
  const rows = Math.round((cols * img.naturalHeight) / img.naturalWidth);
  const lum = sample(img, cols, rows);
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(cols, rows);
  const LEVELS = 5;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const q = Math.min(LEVELS, Math.floor(lum[i] * LEVELS + BAYER[(y & 3) * 4 + (x & 3)]));
      const g = Math.round((q / LEVELS) * 255);
      out.data[i * 4] = g;
      out.data[i * 4 + 1] = g;
      out.data[i * 4 + 2] = g;
      out.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}

// Dense characters stand for ink, so the ramp flips with the theme.
function toAscii(img, dark) {
  const lum = sample(img, ASCII_COLS, ASCII_ROWS);
  const lines = [];
  for (let y = 0; y < ASCII_ROWS; y++) {
    let line = '';
    for (let x = 0; x < ASCII_COLS; x++) {
      const v = lum[y * ASCII_COLS + x];
      const ink = dark ? v : 1 - v;
      line += RAMP[Math.min(RAMP.length - 1, Math.floor(ink * RAMP.length))];
    }
    lines.push(line);
  }
  return lines;
}

export default function Portrait({ src, alt, tr, theme }) {
  const imgRef = useRef(null);
  const canvasRef = useRef(null);
  const [mode, setMode] = useState('photo');
  const [ready, setReady] = useState(false);
  const [ascii, setAscii] = useState([]);
  const [shownRows, setShownRows] = useState(ASCII_ROWS);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return undefined;
    const done = () => setReady(true);
    if (img.complete && img.naturalWidth) done();
    else img.addEventListener('load', done, { once: true });
    return () => img.removeEventListener('load', done);
  }, []);

  useEffect(() => {
    if (!ready) return;
    setAscii(toAscii(imgRef.current, theme === 'dark'));
  }, [ready, theme]);

  // Each switch answers with its own short build-up: the pixel view resolves
  // from coarse to fine, the ASCII view prints row by row.
  useEffect(() => {
    if (!ready || mode === 'photo') return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const img = imgRef.current;
    const timers = [];

    if (mode === 'pixel') {
      const steps = reduced ? PIXEL_STEPS.slice(-1) : PIXEL_STEPS;
      steps.forEach((cols, i) => {
        timers.push(window.setTimeout(() => drawPixels(canvasRef.current, img, cols), i * 90));
      });
    }

    let raf = 0;
    if (mode === 'ascii') {
      if (reduced) {
        setShownRows(ASCII_ROWS);
      } else {
        const start = performance.now();
        const tick = (now) => {
          const n = Math.min(ASCII_ROWS, Math.ceil(((now - start) / 520) * ASCII_ROWS));
          setShownRows(n);
          if (n < ASCII_ROWS) raf = requestAnimationFrame(tick);
        };
        setShownRows(0);
        raf = requestAnimationFrame(tick);
      }
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      cancelAnimationFrame(raf);
    };
  }, [mode, ready]);

  const modes = [
    { id: 'photo', label: tr ? 'Fotoğraf' : 'Photo' },
    { id: 'pixel', label: tr ? 'Piksel' : 'Pixel' },
    { id: 'ascii', label: 'ASCII' },
  ];

  const asciiText = ascii.map((line, i) => (i < shownRows ? line : '')).join('\n');

  return (
    <figure className={`hero-photo portrait is-${mode}`}>
      <div className="portrait-frame" data-ascii-target="portrait">
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          width="896"
          height="1200"
          loading="eager"
          fetchPriority="high"
          decoding="async"
        />
        <canvas ref={canvasRef} className="portrait-pixels" aria-hidden="true" />
        <pre
          className="portrait-ascii"
          aria-hidden="true"
          style={{
            '--cols': ASCII_COLS,
            '--lh': ((4 / 3) * ASCII_COLS * CHAR_W) / ASCII_ROWS,
          }}
        >
          {asciiText}
        </pre>
      </div>
      <figcaption className="portrait-modes" role="group" aria-label={tr ? 'Portre görünümü' : 'Portrait view'}>
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`view${mode === m.id ? ' is-active' : ''}`}
            aria-pressed={mode === m.id}
            disabled={m.id !== 'photo' && !ready}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </figcaption>
    </figure>
  );
}
