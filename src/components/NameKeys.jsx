import { useEffect, useRef, useState } from 'react';

// The name in the hero is a keyboard. Press S, I, R, A... and every matching
// letter goes down with your finger and springs back when you let go; the note
// under it says how long the page took to answer, measured, not claimed.
// The letters also give a little under the cursor and can be clicked or tapped.

const LINES = ['Siraç', 'Göktuğ', 'Şimşek'];
const REST = 600; // font weight at rest
const DOWN = 860; // and with the key all the way down
const STIFF = 520;
const DAMP = 22;

// ş, Ş and s are one key; so are ı, İ and i
const keyOf = (ch) => ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace('ı', 'i');
const LETTERS = LINES.flatMap((line, row) => [...line].map((ch, col) => ({ ch, row, col, key: keyOf(ch) })));
const typing = (el) => el instanceof Element && el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]');

export default function NameKeys({ tr }) {
  const rootRef = useRef(null);
  const [note, setNote] = useState(null); // { ch, ms } or { ch, ms: null } for a letter that is not in the name

  useEffect(() => {
    const root = rootRef.current;
    const els = [...root.querySelectorAll('.key')];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const caps = els.map(() => ({ s: 0, v: 0, held: false, near: 0, shown: '' }));
    let visible = true;
    let raf = 0;
    let last = 0;
    let hover = -1;
    let touched = -1;

    const paint = (i) => {
      const c = caps[i];
      const s = Math.max(-0.35, Math.min(1.1, c.s));
      const look = `${Math.round((REST + (DOWN - REST) * s) / 10) * 10}|${(s * 0.055).toFixed(3)}|${(1 - s * 0.09).toFixed(3)}${s === 0 ? '|rest' : ''}`;
      if (look === c.shown) return;
      c.shown = look;
      const [weight, dy, sy] = look.split('|');
      const rest = s === 0;
      els[i].style.fontWeight = rest ? '' : weight;
      els[i].style.transform = rest ? '' : `translateY(${dy}em) scaleY(${sy})`;
    };

    const goalOf = (i) => (caps[i].held ? 1 : caps[i].near);
    const settle = () => {
      // a key going down pulls the ones beside it with it, a little
      for (let i = 0; i < caps.length; i++) {
        const beside = [i - 1, i + 1].some((j) => LETTERS[j]?.row === LETTERS[i].row && (caps[j].held || j === hover));
        caps[i].near = i === hover ? 0.5 : beside ? 0.16 : 0;
      }
    };

    const tick = (now) => {
      raf = 0;
      let dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let moving = false;
      while (dt > 0) {
        const h = Math.min(dt, 0.008);
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          c.v += ((goalOf(i) - c.s) * STIFF - c.v * DAMP) * h;
          c.s += c.v * h;
        }
        dt -= h;
      }
      for (let i = 0; i < caps.length; i++) {
        const c = caps[i];
        if (Math.abs(goalOf(i) - c.s) < 0.004 && Math.abs(c.v) < 0.04) { c.s = goalOf(i); c.v = 0; } else moving = true;
        paint(i);
      }
      if (moving) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      settle();
      if (reduced.matches) {
        caps.forEach((c, i) => { c.s = goalOf(i); paint(i); });
        return;
      }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };

    // Time from the hardware event to the frame that shows the answer.
    const measure = (e, ch) => {
      const pressed = e.timeStamp;
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          setNote({ ch, ms: Math.max(1, Math.round(performance.now() - pressed)) });
        };
        channel.port2.postMessage(0);
      });
    };
    const press = (list, e, ch) => {
      for (const i of list) {
        caps[i].held = true;
        caps[i].s = Math.max(caps[i].s, 0.55); // most of the way down in the very first frame
        paint(i);
      }
      wake();
      measure(e, ch);
    };

    const onKey = (e) => {
      if (!visible || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || typing(e.target)) return;
      const html = document.documentElement;
      if (html.classList.contains('is-fighting') || html.style.overflow === 'hidden') return; // the fight and the arcade own the keys
      if (!/\p{L}/u.test(e.key)) return;
      const key = keyOf(e.key);
      const list = LETTERS.flatMap((l, i) => (l.key === key ? [i] : []));
      if (list.length) press(list, e, e.key.toLocaleUpperCase(tr ? 'tr' : 'en'));
      else setNote({ ch: e.key.toLocaleUpperCase(tr ? 'tr' : 'en'), ms: null });
    };
    const onKeyUp = (e) => {
      if (e.key.length !== 1) return;
      const key = keyOf(e.key);
      LETTERS.forEach((l, i) => { if (l.key === key) caps[i].held = false; });
      wake();
    };
    const letGo = () => {
      for (const c of caps) c.held = false;
      touched = -1;
      wake();
    };
    const indexOf = (e) => els.indexOf(e.target instanceof Element ? e.target.closest('.key') : null);
    const onOver = (e) => {
      if (e.pointerType === 'touch') return;
      const i = indexOf(e);
      if (i !== hover) { hover = i; wake(); }
    };
    const onLeave = () => { if (hover !== -1) { hover = -1; wake(); } };
    const onDown = (e) => {
      const i = indexOf(e);
      if (i < 0 || e.button || document.documentElement.classList.contains('is-fighting')) return;
      touched = i;
      press([i], e, LETTERS[i].ch.toLocaleUpperCase('tr'));
    };
    const onUp = () => { if (touched >= 0) letGo(); };

    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) { hover = -1; letGo(); }
    });
    seen.observe(root);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', letGo);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', letGo);
    };
  }, [tr]);

  let n = 0;
  return (
    <div className="hero-title">
      <h1 id="hero-name" className="hero-name">
        <span className="sr-only">Siraç Göktuğ Şimşek</span>
        <span ref={rootRef} className="keys" aria-hidden="true">
          {LINES.map((line) => (
            <span className="line" key={line}>
              {[...line].map((ch, i) => <span className="key" key={i} style={{ '--i': n++ }}>{ch}</span>)}
            </span>
          ))}
        </span>
      </h1>
      <p className="hero-note">
        {!note && (
          <>
            <span className="for-keys">{tr ? 'Bu isim bir klavye. Bir harfe bas.' : 'This name is a keyboard. Press a letter.'}</span>
            <span className="for-touch">{tr ? 'Bu isim bir klavye. Bir harfe dokun.' : 'This name is a keyboard. Tap a letter.'}</span>
          </>
        )}
        {note && note.ms !== null && (tr ? `${note.ch} tuşu ${note.ms} ms’de ekranda.` : `${note.ch} was on screen in ${note.ms} ms.`)}
        {note && note.ms === null && (tr ? `Adımda ${note.ch} yok. Başka bir harf dene.` : `There is no ${note.ch} in my name. Try another letter.`)}
      </p>
    </div>
  );
}
