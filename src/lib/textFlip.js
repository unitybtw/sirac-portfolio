// Changes the page's language the way a departures board changes its rows: every
// line of text on screen turns over on its own axis and comes round in the other
// language, in a wave that spreads from the switch. Each block is a view-transition
// snapshot, so nothing is laid out while it turns; without support it just changes.

const LIMIT = 48; // blocks; more than a screenful of text
const SPREAD = 0.28; // ms of delay per pixel away from the switch
const MAX_DELAY = 360;
const TURN = 190; // each half of the turn

let current = null;

function textBlocks() {
  const top = document.querySelector('.header')?.getBoundingClientRect().bottom || 0;
  const found = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (!walker.currentNode.data.trim()) continue;
    let el = walker.currentNode.parentElement;
    if (!el || el.closest('script, style, noscript, .sr-only, .lang-switch, .hero-name, [aria-hidden="true"], [role="dialog"]')) continue;
    while (el.parentElement && getComputedStyle(el).display.startsWith('inline') && !el.matches('a, button')) el = el.parentElement;
    if (found.has(el) || el.querySelector('canvas, img, input, textarea')) continue;
    const r = el.getBoundingClientRect();
    const inHeader = el.closest('.header');
    if (r.width < 2 || r.height < 2 || r.top >= window.innerHeight || r.bottom <= 0 || (!inHeader && r.top < top)) continue;
    if (!el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })) continue;
    found.add(el);
  }
  // a link inside a paragraph turns with its paragraph
  return [...found].filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (found.has(p)) return false;
    return true;
  }).slice(0, LIMIT);
}

export function flipText(commit, origin) {
  const root = document.documentElement;
  const plain = !document.startViewTransition || !origin || root.classList.contains('is-fighting')
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  current?.skipTransition();
  if (plain) {
    commit();
    return;
  }
  const blocks = textBlocks().map((el, i) => {
    const r = el.getBoundingClientRect();
    return { el, name: `flip-${i}`, text: el.textContent, far: Math.hypot(r.left + Math.min(r.width, 300) / 2 - origin.x, r.top + r.height / 2 - origin.y) };
  });
  for (const b of blocks) b.el.style.viewTransitionName = b.name;
  root.classList.add('transition-lang');

  const vt = document.startViewTransition(commit);
  current = vt;
  vt.ready.then(() => {
    for (const b of blocks) {
      if (!b.el.isConnected || b.el.textContent === b.text) continue;
      const delay = Math.min(MAX_DELAY, b.far * SPREAD);
      const turn = (part, frames, options) => root.animate(frames, { fill: 'both', ...options, pseudoElement: `::view-transition-${part}(${b.name})` });
      turn('old', [
        { opacity: 1, transform: 'perspective(500px) rotateX(0deg)' },
        { opacity: 1, transform: 'perspective(500px) rotateX(-90deg)' },
      ], { duration: TURN, delay, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' });
      turn('new', [
        { opacity: 1, transform: 'perspective(500px) rotateX(90deg)', easing: 'cubic-bezier(0.1, 0.5, 0.4, 1)' },
        { opacity: 1, transform: 'perspective(500px) rotateX(-14deg)', offset: 0.62, easing: 'ease-in-out' },
        { opacity: 1, transform: 'perspective(500px) rotateX(0deg)' },
      ], { duration: TURN * 1.7, delay: delay + TURN });
    }
  }).catch(() => { /* skipped: the new language is already on the page */ });
  vt.finished.catch(() => {}).then(() => {
    if (current !== vt) return; // a newer press has named the blocks again
    current = null;
    for (const b of blocks) b.el.style.viewTransitionName = '';
    root.classList.remove('transition-lang');
  });
}
