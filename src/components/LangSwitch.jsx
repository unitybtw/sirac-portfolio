import { useEffect, useRef, useState } from 'react';

// The language switch: two split-flap tiles, like a departures board. Each one
// drops through a few letters before it lands, the second a beat after the
// first. Hovering lifts the flaps a little, so the next letter shows beneath.

const REEL = 'ABCÇDEGĞIİKLMNOÖPRSŞTUÜZ';
const DROPS = [4, 6]; // letters each tile falls through
const DROP = 74; // ms per letter; the last one is slower and settles

const codeFor = (tr) => (tr ? 'EN' : 'TR'); // what a press gives you

export default function LangSwitch({ tr, onToggle }) {
  const ref = useRef(null);
  const [first] = useState(() => codeFor(tr)); // after this the letters belong to the animation
  const shown = useRef(first);

  useEffect(() => {
    const next = codeFor(tr);
    if (shown.current === next) return undefined;
    shown.current = next;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let live = true;
    const running = [];
    const tiles = [...ref.current.querySelectorAll('.flap')];

    const drop = async (tile, to, last) => {
      const [top, bottom, front, back] = tile.children;
      const from = bottom.textContent;
      top.textContent = to; // waits behind the falling leaf
      front.textContent = from;
      back.textContent = to;
      const ms = last ? DROP * 1.5 : DROP;
      const fall = front.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: ms * 0.5, easing: 'ease-in', fill: 'both' });
      running.push(fall);
      await fall.finished;
      const land = back.animate(
        last
          ? [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)', offset: 0.45 }, { transform: 'rotateX(24deg)', offset: 0.7 }, { transform: 'rotateX(0deg)' }]
          : [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }],
        { duration: last ? ms * 2.4 : ms * 0.5, easing: 'ease-out', fill: 'both' },
      );
      running.push(land);
      await land.finished;
      if (!live) return;
      bottom.textContent = to;
      front.textContent = to;
      fall.cancel();
      land.cancel();
    };
    const beneath = codeFor(!tr); // the letters a lifted flap lets you glimpse
    const settle = (tile, i) => { [...tile.children].forEach((leaf, n) => { leaf.textContent = n ? next[i] : beneath[i]; }); };

    tiles.forEach(async (tile, i) => {
      if (still || !tile.animate) { settle(tile, i); return; }
      try {
        const start = Math.floor(Math.random() * REEL.length);
        for (let k = 1; k <= DROPS[i] && live; k++) {
          const last = k === DROPS[i];
          await drop(tile, last ? next[i] : REEL[(start + k * 5) % REEL.length], last);
        }
        if (live) settle(tile, i);
      } catch { /* cancelled by a newer press, which sets its own letters */ }
    });
    return () => {
      live = false;
      for (const a of running) a.cancel();
      tiles.forEach(settle);
    };
  }, [tr]);

  return (
    <button
      ref={ref}
      type="button"
      className="lang-switch"
      aria-label={tr ? 'Switch to English' : 'Türkçeye geç'}
      lang={tr ? 'en' : 'tr'}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onToggle({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      {[...first].map((letter, i) => (
        <span key={i} className="flap" aria-hidden="true">
          <span className="leaf leaf-top">{codeFor(first !== 'EN')[i]}</span>
          <span className="leaf leaf-bottom">{letter}</span>
          <span className="leaf leaf-top leaf-front">{letter}</span>
          <span className="leaf leaf-bottom leaf-back">{letter}</span>
        </span>
      ))}
    </button>
  );
}
