import { useEffect, useRef } from 'react';
import {
  FRAMES, BANG, BODY, H, AX, PLAYER_FRAMES, PLAYER_BODY, SHOULDER,
} from '../game/knightSprites';
import { fight, controls, KNIGHT_MAX, phaseFor, selectWeapon, isFightDisabledOnDevice, stopFight } from '../game/fightStore';
import { WEAPON, WEAPONS } from '../game/weapons';
import { learn, adaptLive, levelOf, favouriteWeapon, loadMemory, skillsAt, nextSkill, MAX_LEVEL } from '../game/knightMemory';
import { targetAt, hitElement, addMark, layoutOf } from '../game/damage';
import { createBlackHoleFx } from '../game/blackHoleFx';
import { swallowBegin, swallowEnd, swallowStep, frontOf, spaceState, pageGone, pulling, releaseAll } from '../game/gravity';
import { playSfx, unlockAudio, updateChargeLoop, stopChargeLoop, stopAllLoops } from '../game/fightAudio';

// A 1-bit pixel knight who lives on the page's horizontal lines.
//
// Calm mode: section rules, table rows, image tops and form underlines are
// one-way platforms. He runs while you scroll, drops down or leaps up to stay
// near what you read, and kneels when the page rests.
//
// Fight mode (started from the end of the page): you play a soldier on those
// same lines. Move with A/D, jump with W or Space (twice in the air), drop with
// S, dash with Shift, aim with the mouse and hold to fire. The camera follows
// you. The knight only hurts you when his steel actually reaches your body.
// He fights in three phases: sword and shield, then rage (combos, leaping slams
// that send shockwaves along the line, sword waves), then a last stand that
// adds a whirlwind. Every bullet that misses him lands in the page.

const G = 2600;
const FALL_MAX = 1900;
const SWING_MS = 150; // one katana cut
const ROCKET_V = 1100;

const RUN = 305;
const JUMP_V = 1040;
const AIR_JUMP_V = 940;
const DASH_V = 960;
const DASH_MS = 170;
const DASH_COOLDOWN = 650;
const HURT_GRACE = 1000;

// Each line is a segment from (x0, ya) to (x1, yb) in page coordinates: flat on a
// healthy page, sloped where a hit has tilted or dropped its element. `y` is its
// middle, for choosing between lines; heightAt() is where the feet go.
function readPlatforms() {
  const list = [];
  const sx = window.scrollX;
  const sy = window.scrollY;
  const memo = new Map();
  const add = (el, edgeFn, edgeName) => {
    const { rect, matrix } = layoutOf(el, memo);
    const y = edgeFn(rect);
    if (rect.right - rect.left < 40) return;
    let a = { x: rect.left, y };
    let b = { x: rect.right, y };
    if (matrix) {
      a = matrix.transformPoint(a);
      b = matrix.transformPoint(b);
      if (a.x > b.x) [a, b] = [b, a];
    }
    list.push({ x0: a.x + sx, x1: b.x + sx, ya: a.y + sy, yb: b.y + sy, y: Math.round((a.y + b.y) / 2 + sy), el, edge: edgeName });
  };
  const visible = (el) => el.getClientRects().length > 0;
  const tops = (sel) => document.querySelectorAll(sel).forEach((el) => { if (visible(el)) add(el, (r) => r.top, 'top'); });
  const bottoms = (sel) => document.querySelectorAll(sel).forEach((el) => { if (visible(el)) add(el, (r) => r.bottom - 1, 'bottom'); });

  document.querySelectorAll('.section').forEach((el) => {
    if (el.closest('.games-band') || !visible(el)) return; // the band's own edge is the line there
    const cs = getComputedStyle(el);
    const pl = parseFloat(cs.paddingLeft);
    const pr = parseFloat(cs.paddingRight);
    const pt = parseFloat(cs.paddingTop);
    const { rect } = layoutOf(el, memo);
    if (rect.right - rect.left - pl - pr < 40) return;
    const y = Math.round(rect.top + pt + sy);
    list.push({ x0: rect.left + pl + sx, x1: rect.right - pr + sx, ya: y, yb: y, y, el, edge: 'top' });
  });
  tops('.facts, .statement, .games-band, .skills > div, .project-media, .project-name, .project-stack, .sub-label, .table li, .entry:not(:first-child), .entry.is-open .entry-body p:first-child, .gh-heatmap-card, .gh-heatmap-scroll, .armory, .rack, .colophon');
  bottoms('.statement, .bio, .skills, .project-media, .project-desc, .project-role, .project-links, .table, .entries, .gh-heatmap-scroll, .gh-heatmap-card, .contact-email, .contact-actions, .field input, .field textarea, .form-foot, .rack, .rack-choice');
  // split very tall display text blocks (like the About statement) with a midpoint ledge so climbing stays effortless
  document.querySelectorAll('.statement').forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 260) return;
    const y = Math.round(rect.top + rect.height * 0.5 + sy);
    list.push({ x0: rect.left + sx, x1: rect.right + sx, ya: y, yb: y, y, el, edge: 'mid' });
  });
  // the bottom of the page is a floor, so nobody falls out of the world
  const doc = document.documentElement;
  const fy = doc.scrollHeight - 28;
  list.push({ x0: 0, x1: doc.clientWidth, ya: fy, yb: fy, y: fy, el: doc, edge: 'floor', floor: true });
  return list.sort((a, b) => a.y - b.y);
}

// where the line is under x
const heightAt = (p, x) => (p.x1 - p.x0 < 1 ? p.ya : p.ya + ((Math.min(p.x1, Math.max(p.x0, x)) - p.x0) * (p.yb - p.ya)) / (p.x1 - p.x0));

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const overlap = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

// Where a segment first enters a box, as a fraction of its length; -1 if it misses.
function segmentHits(x0, y0, x1, y1, l, t, r, b) {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - l, r - x0, y0 - t, b - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return -1;
    } else {
      const u = q[i] / p[i];
      if (p[i] < 0) {
        if (u > t1) return -1;
        if (u > t0) t0 = u;
      } else {
        if (u < t0) return -1;
        if (u < t1) t1 = u;
      }
    }
  }
  return t0;
}

export default function Knight() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const ctx = canvas.getContext('2d');
    const root = document.documentElement;

    let dpr = 1;
    let vw = 0;
    let vh = 0;
    let cell = 4; // device pixels per sprite pixel
    let s = 2; // CSS pixels per sprite pixel
    let platforms = [];
    let raf = 0;
    const BOX = 180;
    const touch = window.matchMedia('(hover: none)').matches;
    let boxed = null; // on an ordinary page the canvas is a small window around him
    let nap = 0; // timer between looks while he kneels
    let rest = null; // where he settles when the page stops: { el, edge, x, tries, floor }
    let clockOffset = 0; // the game clock runs ahead of the page's when a dev simulation fast-forwards it
    const clock = () => performance.now() + clockOffset;
    let last = clock();
    let frameCount = 0;

    let lastScroll = window.scrollY;
    let scrollVel = 0;
    let scrollSpeed = 0;
    let scrollDir = 1;
    let still = 0;
    let idle = 0;

    let phase = fight.get().phase;
    let pointer = null; // client coordinates of the mouse or the last touch
    let introTime = 0;
    let offscreenFor = 0;
    let hitMark = { until: 0, big: false };
    let shake = 0;
    const tracers = []; // everything below is in page coordinates
    const bits = [];
    const shells = [];
    const waves = []; // sword waves
    const quakes = []; // shockwaves running along a line

    const keys = { left: false, right: false, down: false, jumpHeld: false };
    const gun = {
      ang: 0, flip: 1, recoil: 0, firing: false, next: 0, bloom: 0.004, flash: 0, reloadUntil: 0,
      combo: 0, lastSwing: 0, swingFrom: 0, swingTo: 0, swingUntil: 0, arc: null, swapAt: 0, parryAt: 0, parryX: 0, parryY: 0,
      chargeStart: 0, shockHits: 0,
    };
    const rockets = [];
    const blasts = [];
    const blackholes = [];
    const bhFlashes = []; // collapse flashes, drawn for a moment after a hole is gone
    let bhId = 0;
    let cinemaUntil = 0; // letterbox bars stay while a hole feeds and a moment after
    let bhFx = null; // the WebGL black hole, made the first time one is fired
    let bhFxFailed = false;
    const discs = [];
    const bolts = [];
    const reflected = [];
    const arrows = []; // crossbow bolts in flight
    const flames = []; // flamethrower puffs
    const grenades = [];

    const me = {
      x: 0, y: 0, vx: 0, vy: 0, dir: 1,
      on: null, ignore: null, ignoreUntil: 0, placed: false,
      state: 'stand', step: 0, stepTime: 0,
      act: null, actUntil: 0, target: 0, combo: 0,
      attackReady: 0, guardReady: 0, lungeReady: 0, slamReady: 0, waveReady: 0, spinReady: 0,
      flinch: 0, hitTimes: [], bangUntil: 0, dead: false, phase: 1, invulnUntil: 0, spinFlip: 0,
      bashReady: 0, riseReady: 0, daggerReady: 0, rainReady: 0, rollReady: 0, rollDir: 1, feint: 0,
      blinkReady: 0, lanceReady: 0, counterReady: 0, crossReady: 0, meteorReady: 0,
      blinkTo: null, blinkFrom: null, meteorHangUntil: 0, meteorDiving: false, lastAdaptAt: 0,
      dropTargetY: 0, farSince: 0,
      progressAt: 0, anchor: null, unsticks: [], trail: [],
    };
    // how he fights this time: worked out from what he remembers of you + live mid-fight adaptation
    let baseMemory = null;
    let brain = { level: 0, iq: 0, lead: 0.1, react: 1.05, dodge: 0.22, feint: 0, antiAir: 0, rush: 1, ranged: 1, counter: 0.2, blink: 0.2, lesson: 'first', skills: new Set() };
    const can = (skill) => brain.skills.has(skill);
    // how you fight this time, for him to remember afterwards
    let track = null;
    const daggers = [];
    const swords = [];

    const pl = {
      x: 0, y: 0, vx: 0, vy: 0, dir: 1,
      on: null, ignore: null, ignoreUntil: 0, active: false,
      state: 'stand', step: 0, stepTime: 0,
      coyote: 0, buffer: 0, airJumps: 1, dashUntil: 0, dashReady: 0, dashDir: 1, parryUntil: 0,
      invulnUntil: 0, hurtUntil: 0, dead: false, trail: [],
    };

    // ── geometry ────────────────────────────────────────────────
    const resize = () => {
      if (isFightDisabledOnDevice() && fight.get().phase !== 'idle') stopFight();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      // a phone resizes the window whenever its toolbar moves: the small canvas stays as it is
      const rect = boxed ? { width: root.clientWidth, height: window.innerHeight } : canvas.getBoundingClientRect();
      vw = Math.round(rect.width) || window.innerWidth;
      vh = Math.round(rect.height) || window.innerHeight;
      cell = Math.max(2, Math.round((vw < 700 ? 1.5 : 2) * dpr));
      s = cell / dpr;
      const cw = Math.round((boxed ? BOX : vw) * dpr);
      const ch = Math.round((boxed ? BOX : vh) * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      platforms = readPlatforms();
    };
    const headerBottom = () => document.querySelector('.header')?.getBoundingClientRect().bottom || 56;
    const band = () => ({
      top: window.scrollY + Math.max(headerBottom() + 60, vh * 0.3),
      bottom: window.scrollY + vh * 0.88,
    });
    const knightBox = () => (me.eaten
      ? { l: -1e9, r: -1e9, t: -1e9, b: -1e9 } // inside the black hole: nothing can reach him
      : { l: me.x + BODY.left * s, r: me.x + BODY.right * s, t: me.y - BODY.top * s, b: me.y });
    const playerBox = () => ({ l: pl.x + PLAYER_BODY.left * s, r: pl.x + PLAYER_BODY.right * s, t: pl.y - PLAYER_BODY.top * s, b: pl.y });
    // a box in front of the knight, in sprite pixels: from `a` to `b` ahead of him, `top` to `bottom` above his feet
    const ahead = (a, b, top, bottom) => {
      const x0 = me.x + me.dir * a * s;
      const x1 = me.x + me.dir * b * s;
      return { l: Math.min(x0, x1), r: Math.max(x0, x1), t: me.y - top * s, b: me.y - bottom * s };
    };
    // windups and cooldowns: longer while he is unhurt, and longer the less he knows (×1.35 at level 0)
    const rage = () => (1 - 0.4 * (1 - fight.get().knightHp / KNIGHT_MAX)) * (1.35 - 0.35 * brain.iq);
    const fightingNow = () => phase === 'intro' || phase === 'fighting';
    const panAt = (x) => clamp(((x - window.scrollX) / Math.max(1, vw) - 0.5) * 1.15, -0.7, 0.7);
    const isScifi = (kind) => kind === 'blackhole' || kind === 'railgun' || kind === 'tesla' || kind === 'disc';

    // the aim point, in page coordinates
    const aimPage = () => {
      if (controls.fire && !me.dead) return { x: me.x, y: me.y - 16 * s }; // touch: aim at the knight
      if (pointer) return { x: pointer.cx + window.scrollX, y: pointer.cy + window.scrollY };
      return { x: pl.x + pl.dir * 200, y: pl.y - 18 * s };
    };

    const place = () => {
      const start = platforms.find((p) => p.el.classList?.contains('facts')) || platforms[0];
      if (!start) return;
      me.on = start;
      me.x = start.x0 + 40;
      me.y = heightAt(start, me.x);
      me.placed = true;
    };

    // ── shared platform physics ─────────────────────────────────
    const land = (b, prevY, now) => {
      for (const p of platforms) {
        if (b.ignore && p.el === b.ignore.el && p.edge === b.ignore.edge && now < b.ignoreUntil) continue;
        if (b.x < p.x0 || b.x > p.x1) continue;
        const h = heightAt(p, b.x);
        if (b.dropTargetY && !p.floor && h < b.dropTargetY - 22) continue;
        if (prevY <= h + 3 && b.y >= h) {
          b.y = h;
          b.vy = 0;
          b.on = p;
          if ('dropTargetY' in b) b.dropTargetY = 0;
          return p;
        }
      }
      return null;
    };
    // keep a body on its line when the layout moves; false if the line is gone
    const follow = (b) => {
      const fresh = platforms.find((p) => p.el === b.on.el && p.edge === b.on.edge && p.x0 === b.on.x0)
        || platforms.find((p) => p.el === b.on.el && p.edge === b.on.edge);
      if (!fresh) {
        b.on = null;
        if (b === me && me.act && !['roar', 'slam', 'meteor', 'rise'].includes(me.act)) {
          me.act = null;
          me.blinkTo = null;
          me.blinkFrom = null;
        }
        return false;
      }
      b.on = fresh;
      b.y = heightAt(fresh, b.x);
      return true;
    };

    // ── knight movement ─────────────────────────────────────────
    const jumpTo = (p, tx, extra = 28) => {
      const py = heightAt(p, tx);
      let vy0 = 0;
      let t = 0;
      // raise the arc until the jump can cover the distance at his top speed
      for (let e = extra; e < extra + 700; e += 40) {
        const rise = Math.max(10, me.y - py + e);
        vy0 = Math.sqrt(2 * G * rise);
        t = vy0 / G + Math.sqrt((2 * Math.max(10, rise - (me.y - py))) / G);
        if (Math.abs(tx - me.x) / t <= 1300) break;
      }
      me.vy = -vy0;
      me.vx = clamp((tx - me.x) / Math.max(t, 0.2), -1300, 1300);
      if (me.vx) me.dir = me.vx > 0 ? 1 : -1;
      me.on = null;
      me.dropTargetY = py;
      me.state = 'jump';
    };

    const drop = (vx, now = clock(), targetY = 0) => {
      me.ignore = me.on;
      me.ignoreUntil = now + 260;
      me.dropTargetY = targetY;
      me.on = null;
      me.vy = 90;
      me.vx = vx;
      me.state = 'fall';
    };

    const walk = (want, speed, dt) => {
      if (!Number.isFinite(want) || !Number.isFinite(speed) || Math.abs(want - me.x) <= 3) return false;
      me.dir = want > me.x ? 1 : -1;
      me.x += me.dir * Math.min(speed * dt, Math.abs(want - me.x));
      me.state = 'run';
      return true;
    };

    const moveToward = (target, tx, speed, dt, now = clock()) => {
      const p = me.on;
      const lo = Math.max(target.x0, p.x0) + 12;
      const hi = Math.min(target.x1, p.x1) - 12;
      const shared = lo < hi;
      const want = shared ? clamp(tx, lo, hi) : target.x0 > p.x1 ? p.x1 - 10 : p.x0 + 10;
      if (walk(want, speed, dt)) return;
      if (target.y > me.y + 4) {
        const dropDir = target.x0 > p.x1 ? 1 : target.x1 < p.x0 ? -1 : 0;
        drop(shared ? 0 : dropDir * 240, now, target.y);
      } else {
        jumpTo(target, shared ? clamp(tx, lo, hi) : clamp(tx, target.x0 + 20, target.x1 - 20));
      }
    };

    // ── calm mode ───────────────────────────────────────────────
    // Drop naturally from just above the viewport top edge instead of popping onto a visible line.
    const reenterFromTop = () => {
      const b = band();
      const near = platforms.find((p) => p.y >= b.top && p.y <= b.bottom && !p.floor)
        || platforms.find((p) => p.y >= window.scrollY + headerBottom() + 20 && !p.floor);
      if (!near) return;
      me.on = null;
      me.ignore = null;
      me.ignoreUntil = 0;
      me.dropTargetY = near.y;
      me.x = clamp(me.x, near.x0 + 20, near.x1 - 20);
      me.y = window.scrollY - 12;
      me.vx = 0;
      me.vy = 220;
      me.state = 'fall';
      idle = 0;
    };

    // Pick a clean step into (or toward) the viewport band in calm mode without multi-screen teleports.
    const pickCalm = (down) => {
      const b = band();
      const mid = b.top + (b.bottom - b.top) * 0.45;
      const solid = platforms.filter((p) => !p.floor && (p.el !== me.on?.el || p.edge !== me.on?.edge));
      const reach = (p) => (me.x < p.x0 ? p.x0 - me.x : me.x > p.x1 ? me.x - p.x1 : 0);
      const pickClosestTo = (list, yGoal) => (
        list.sort((a, c) => (Math.abs(a.y - yGoal) + reach(a) * 0.15) - (Math.abs(c.y - yGoal) + reach(c) * 0.15))[0] || null
      );
      if (down) {
        const maxDrop = Math.max(540, vh * 0.85);
        const inBand = solid.filter((p) => p.y > me.y + 4 && p.y - me.y <= maxDrop && p.y >= b.top - 20 && p.y <= b.bottom + 20);
        if (inBand.length) return pickClosestTo(inBand, mid);
        const below = solid.filter((p) => p.y > me.y + 4 && p.y - me.y <= maxDrop);
        return below.length ? pickClosestTo(below, mid) : solid.find((p) => p.y > me.y + 4) || null;
      }
      const maxJump = Math.max(500, vh * 0.78);
      const inBand = solid.filter((p) => p.y < me.y - 4 && me.y - p.y <= maxJump && p.y >= b.top - 20 && p.y <= b.bottom + 20);
      if (inBand.length) return pickClosestTo(inBand, mid);
      const above = solid.filter((p) => p.y < me.y - 4 && me.y - p.y <= maxJump);
      return above.length ? pickClosestTo(above, mid) : null;
    };

    // Where the words are on screen, in page coordinates.
    const wordsOnScreen = () => {
      const boxes = [];
      for (const icon of document.querySelectorAll('.link svg, .table-go svg, .entry-toggle')) {
        const r = icon.getBoundingClientRect();
        if (r.bottom > 0 && r.top < vh) boxes.push({ l: r.left + window.scrollX, r: r.right + window.scrollX, t: r.top + window.scrollY, b: r.bottom + window.scrollY });
      }
      const range = document.createRange();
      const sx = window.scrollX;
      const sy = window.scrollY;
      for (const root of document.querySelectorAll('main, footer')) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.data.trim()) continue;
          const around = n.parentElement.getBoundingClientRect();
          if (around.bottom < 0 || around.top > vh || around.width < 2) continue;
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) {
            if (r.width > 1 && r.bottom > 0 && r.top < vh) boxes.push({ l: r.left + sx, r: r.right + sx, t: r.top + sy, b: r.bottom + sy });
          }
        }
      }
      return boxes;
    };
    // The nearest place in view to rest without standing on what you are reading.
    const findRest = () => {
      const words = wordsOnScreen();
      const b = band();
      const half = 13 * s;
      let best = null;
      for (const p of platforms) {
        if (p.floor || ((p.y < b.top || p.y > b.bottom) && p !== me.on)) continue;
        for (let x = p.x0 + half; x <= p.x1 - half; x += 12) {
          const y = heightAt(p, x);
          const cost = Math.abs(x - me.x) + Math.abs(y - me.y) * 1.8;
          if (best && cost >= best.cost) continue;
          const box = { l: x - half, r: x + half, t: y - H * s, b: y - 2 };
          if (!words.some((w) => overlap(box, w))) best = { el: p.el, edge: p.edge, x, cost };
        }
      }
      return best;
    };

    const calm = (dt, now) => {
      const b = band();
      const p = me.on;
      const resting = still > 0.45;
      // on a phone he rides his line while the page moves, and catches up once it stops
      if (touch && !resting) {
        idle += dt;
        me.state = scrollSpeed > 25 ? 'stand' : me.state === 'run' ? 'stand' : me.state;
        return;
      }
      const goal = me.y < b.top && (scrollDir > 0 || resting) ? 'down'
        : me.y > b.bottom && (scrollDir < 0 || resting) ? 'up'
        : null;
      if (goal) {
        const target = pickCalm(goal === 'down');
        if (target && ((goal === 'down' && target.y > me.y + 4) || (goal === 'up' && target.y < me.y - 4))) {
          idle = 0;
          moveToward(target, me.x, 560, dt, now);
          return;
        }
      }
      if (scrollSpeed > 30) {
        idle = 0;
        const speed = Math.min(300, 70 + scrollSpeed * 0.35);
        me.x += me.dir * speed * dt;
        if (me.x > p.x1 - 8) { me.x = p.x1 - 8; me.dir = -1; }
        if (me.x < p.x0 + 8) { me.x = p.x0 + 8; me.dir = 1; }
        me.state = 'run';
      } else {
        // look again when the page changes height under him (a row opened, the language changed)
        const floor = platforms.find((q) => q.floor)?.y;
        if (still > 0.3 && rest?.floor !== floor) rest = { ...findRest(), tries: 0, floor };
        // settle beside the text, never on it
        if (still > 0.3 && rest?.el && rest.tries < 240) {
          const spot = platforms.find((q) => q.el === rest.el && q.edge === rest.edge);
          if (spot && (spot !== p || Math.abs(me.x - rest.x) > 3)) {
            rest.tries++;
            idle = 0;
            if (spot === p) walk(rest.x, RUN, dt);
            else moveToward(spot, rest.x, 560, dt, now);
            return;
          }
        }
        idle += dt;
        me.state = idle > 1.4 ? 'sit' : 'stand';
      }
    };

    // ── effects ─────────────────────────────────────────────────
    const burst = (x, y, n, power = 1) => {
      for (let i = 0; i < n; i++) {
        bits.push({
          x, y,
          vx: (Math.random() - 0.5) * 520 * power,
          vy: -Math.random() * 520 * power - 80,
          life: 0.35 + Math.random() * 0.35,
        });
      }
      if (bits.length > 300) bits.splice(0, bits.length - 300);
    };

    const flash = () => {
      const el = document.createElement('div');
      el.className = 'fight-flash';
      document.body.appendChild(el);
      window.setTimeout(() => el.remove(), 420);
    };

    const damageAt = (x, y, kind, dir, angle = 0, power = 1) => {
      const el = targetAt(x - window.scrollX, y - window.scrollY);
      if (el) hitElement(el, { dir, power });
      addMark(kind, x, y, angle);
    };

    // ── the player ──────────────────────────────────────────────
    const spawnPlayer = () => {
      const armory = platforms.find((p) => p.el.classList?.contains('armory'));
      const visible = platforms.filter((p) => !p.floor && p.y > window.scrollY + headerBottom() + 60 && p.y < window.scrollY + vh - 40);
      const p = armory && armory.y < window.scrollY + vh ? armory : visible[visible.length - 1] || platforms[platforms.length - 1];
      pl.on = p;
      pl.x = clamp(p.x1 - 120, p.x0 + 20, p.x1 - 20);
      pl.y = heightAt(p, pl.x);
      pl.vx = 0;
      pl.vy = 0;
      pl.dir = -1;
      pl.dead = false;
      pl.active = true;
      pl.airJumps = 1;
      pl.invulnUntil = 0;
      pl.trail = [];
    };

    const hurtPlayer = (dmg, fromX, now) => {
      if (pl.dead || now < pl.invulnUntil || now < pl.dashUntil || !fightingNow()) return false;
      const hp = Math.max(0, fight.get().playerHp - dmg);
      fight.set({ playerHp: hp });
      pl.invulnUntil = now + HURT_GRACE;
      pl.hurtUntil = now + 260;
      pl.vx = Math.sign(pl.x - fromX || 1) * 420;
      pl.vy = -480;
      pl.on = null;
      shake = 0.25;
      flash();
      burst(pl.x, pl.y - 14 * s, 10, 1);
      playSfx('hitPlayer', { pan: panAt(pl.x) });
      // after a hit he steps back from his combo, so one mistake costs one heart
      me.combo = 0;
      me.attackReady = Math.max(me.attackReady, now + 1100);
      if (hp <= 0) {
        pl.dead = true;
        gun.firing = false;
        fight.set({ phase: 'lost' });
      }
      return true;
    };

    const stepPlayer = (dt, now) => {
      if (!pl.active) return;
      const left = keys.left || controls.left;
      const right = keys.right || controls.right;
      if (controls.jump) { controls.jump = false; pl.buffer = now + 140; }
      if (controls.dash) { controls.dash = false; tryDash(now); }
      const want = pl.dead || !fightingNow() ? 0 : (right ? 1 : 0) - (left ? 1 : 0);
      const dashing = now < pl.dashUntil;

      if (dashing) {
        pl.vx = pl.dashDir * DASH_V;
        pl.vy = Math.min(pl.vy, 0);
      } else if (now > pl.hurtUntil) {
        const acc = pl.on ? 2800 : 1700;
        const held = weapon();
        const target = want * RUN * (held.heavy && (gun.firing || controls.fire) ? held.heavy : 1);
        if (pl.vx < target) pl.vx = Math.min(target, pl.vx + acc * dt);
        else if (pl.vx > target) pl.vx = Math.max(target, pl.vx - acc * dt);
      }

      // jumping: buffered presses, a short grace after walking off a line, one more jump in the air
      if (pl.buffer > now && !pl.dead && fightingNow()) {
        if (track && (pl.on || pl.coyote > now || pl.airJumps > 0)) track.jumps++;
        if (pl.on || pl.coyote > now) {
          pl.vy = -JUMP_V;
          pl.on = null;
          pl.coyote = 0;
          pl.buffer = 0;
          burst(pl.x, pl.y, 3, 0.3);
          playSfx('jump', { pan: panAt(pl.x) });
        } else if (pl.airJumps > 0) {
          pl.airJumps--;
          pl.vy = -AIR_JUMP_V;
          pl.buffer = 0;
          burst(pl.x, pl.y, 4, 0.4);
          playSfx('jump', { air: true, pan: panAt(pl.x) });
        }
      }
      if (keys.down && pl.on && !pl.on.floor && !pl.dead) {
        pl.ignore = pl.on;
        pl.ignoreUntil = now + 250;
        pl.on = null;
        pl.vy = 80;
        keys.down = false;
      }

      if (pl.on) {
        if (follow(pl)) {
          pl.x += pl.vx * dt;
          if (pl.x < pl.on.x0 - 2 || pl.x > pl.on.x1 + 2) {
            pl.on = null;
            pl.coyote = now + 110;
          } else pl.y = heightAt(pl.on, pl.x);
        }
      } else {
        const prevY = pl.y;
        if (!dashing) {
          // a short hop when the jump key is let go early
          const g = pl.vy < 0 && !keys.jumpHeld ? G * 1.9 : G;
          pl.vy = Math.min(FALL_MAX, pl.vy + g * dt);
        }
        pl.x += pl.vx * dt;
        pl.y += pl.vy * dt;
        if (pl.vy > 0 && land(pl, prevY, now)) {
          const dropH = pl.y - prevY;
          pl.airJumps = 1;
          if (prevY < pl.y - 1 && pl.vy === 0) {
            burst(pl.x, pl.y, 2, 0.3);
            if (fightingNow()) playSfx('land', { heavy: dropH > 12, pan: panAt(pl.x) });
          }
        }
      }
      pl.x = clamp(pl.x, 16, root.clientWidth - 16);
      if (pl.y > root.scrollHeight + 100) spawnPlayer();

      const a = aimPage();
      if (!pl.dead) pl.dir = a.x >= pl.x ? 1 : -1;
      if (dashing) {
        pl.trail.push({ x: pl.x, y: pl.y, until: now + 120 });
      }
      pl.trail = pl.trail.filter((t) => t.until > now);

      const prev = pl.state;
      pl.state = pl.dead ? 'down'
        : now < pl.hurtUntil ? 'hurt'
        : dashing ? 'dash'
        : !pl.on ? (pl.vy < 0 ? 'jump' : 'fall')
        : Math.abs(pl.vx) > 30 ? 'run' : 'stand';
      if (pl.state === 'run') {
        pl.stepTime += dt * (Math.abs(pl.vx) / RUN);
        if (pl.stepTime > 0.085) { pl.stepTime = 0; pl.step++; }
      } else if (prev !== pl.state) pl.step = 0;
    };

    const tryDash = (now) => {
      if (!fightingNow() || pl.dead || now < pl.dashReady) return;
      const left = keys.left || controls.left;
      const right = keys.right || controls.right;
      pl.dashDir = right && !left ? 1 : left && !right ? -1 : pl.dir;
      pl.dashUntil = now + DASH_MS;
      if (track) track.dashes++;
      pl.dashReady = now + DASH_COOLDOWN;
      pl.vy = 0;
      burst(pl.x, pl.y - 6 * s, 5, 0.4);
      playSfx('dash', { pan: panAt(pl.x) });
    };

    // ── the weapon in the soldier's hands ───────────────────────
    const weapon = () => WEAPON[fight.get().weapon] || WEAPON.ak;
    const reloading = () => fight.get().reloading;
    const reloadProgress = (now) => 1 - clamp((gun.reloadUntil - now) / (weapon().reload || 1), 0, 1);
    const gs = () => s * 0.72; // weapon pixels are a little finer than the body's

    const shoulder = () => ({ x: pl.x + pl.dir * 1.5 * s, y: pl.y - (H - SHOULDER[1]) * s });

    // the katana's angle against the aim: raised at rest, sweeping through a cut
    const swingOffset = (now) => {
      if (now >= gun.swingUntil) return -0.9;
      const span = gun.combo === 3 ? SWING_MS * 1.4 : SWING_MS;
      const t = 1 - (gun.swingUntil - now) / span;
      return gun.swingFrom + (gun.swingTo - gun.swingFrom) * (1 - (1 - t) ** 3);
    };

    // where a weapon pixel is right now, in page coordinates
    const gunPoint = (cx, cy, now) => {
      const w = weapon();
      let ang = gun.ang;
      if (w.kind === 'blade') ang += gun.flip * swingOffset(now);
      else if (reloading()) ang += gun.flip * 0.7 * Math.sin(Math.PI * reloadProgress(now));
      const sh = shoulder();
      const reach = 3 * s - gun.recoil * 5 * (w.kick || 1);
      const px = sh.x + Math.cos(ang) * reach;
      const py = sh.y + Math.sin(ang) * reach + 2 * s;
      const g = gs();
      const dx = (cx - w.pivot[0]) * g;
      const dy = (cy - w.pivot[1]) * g * gun.flip;
      return { x: px + dx * Math.cos(ang) - dy * Math.sin(ang), y: py + dx * Math.sin(ang) + dy * Math.cos(ang), ang, px, py };
    };

    const startReload = (now) => {
      const st = fight.get();
      const w = weapon();
      if (!w.mag || st.reloading || st.ammo === w.mag || st.phase !== 'fighting' || pl.dead) return;
      if (track) track.reloads = (track.reloads || 0) + 1;
      gun.chargeStart = 0;
      stopChargeLoop();
      fight.set({ reloading: true });
      gun.reloadUntil = now + w.reload;
      playSfx('reloadStart', { scifi: isScifi(w.kind), pan: panAt(pl.x) });
      if (!['rocket', 'blackhole', 'railgun', 'tesla', 'disc'].includes(w.kind)) {
        const m = gunPoint(w.pivot[0] + 6, w.pivot[1] + 3, now);
        shells.push({ x: m.x, y: m.y, vx: gun.flip * 40, vy: 60, life: 1.2, big: true });
      }
    };

    const swap = (id, now) => {
      if (!WEAPON[id] || id === fight.get().weapon || pl.dead) return;
      selectWeapon(id);
      const w = WEAPON[id];
      gun.reloadUntil = 0;
      gun.chargeStart = 0;
      stopChargeLoop();
      gun.bloom = w.bloom ? w.bloom[0] : 0;
      gun.swingUntil = 0;
      gun.next = Math.max(gun.next, now + 220); // a moment to bring it up
      gun.swapAt = now;
      playSfx('swap', { pan: panAt(pl.x) });
      if (fight.get().ammo <= 0) startReload(now);
    };
    const cycle = (step, now) => {
      const i = WEAPONS.findIndex((w) => w.id === fight.get().weapon);
      swap(WEAPONS[(i + step + WEAPONS.length) % WEAPONS.length].id, now);
    };

    const ricochet = (x, y, now) => {
      burst(x, y, 5, 0.6);
      const r = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      tracers.push({ x0: x, y0: y, x1: x + Math.cos(r) * 120, y1: y + Math.sin(r) * 120, until: now + 60 });
      if (fightingNow()) playSfx('ricochet', { pan: panAt(x) });
    };

    // a heavy hit knocks him out of a swing, a charge or his guard
    const stagger = (now, ms = 550) => {
      if (me.dead || me.act === 'roar' || !me.on) return;
      if (!me.act || me.act === 'recover' || me.act === 'spin') return;
      me.act = 'recover';
      me.actUntil = now + ms;
      me.state = 'hurt';
      me.combo = 0;
      if (me.guardReady < now + 2500) me.guardReady = now + 2500;
    };
    const shove = (dir, px) => {
      if (me.on) me.x = clamp(me.x + dir * px, me.on.x0 + 8, me.on.x1 - 8);
    };

    // one bullet or pellet; true if it reached the knight
    const bullet = (w, m, a, dist, now) => {
      const pierce = w.kind === 'pierce';
      const x1 = m.x + Math.cos(a) * dist;
      const y1 = m.y + Math.sin(a) * dist;
      const dir = Math.sign(x1 - m.x) || 1;
      let ex = x1;
      let ey = y1;
      let onKnight = false;
      if (phase === 'fighting' && !me.dead && me.act !== 'roll') {
        const k = knightBox();
        const t = segmentHits(m.x, m.y, x1, y1, k.l, k.t, k.r, k.b);
        if (t >= 0) {
          const hx = m.x + (x1 - m.x) * t;
          const hy = m.y + (y1 - m.y) * t;
          onKnight = true;
          if (!pierce) { ex = hx; ey = hy; }
          const shielded = me.state === 'block' && (m.x - me.x) * me.dir > 0;
          if (me.act === 'counter' && now >= me.invulnUntil) {
            if (!pierce && !w.breaks) {
              ricochet(hx, hy, now);
              const ra = Math.atan2(pl.y - 14 * s - hy, pl.x - hx);
              reflected.push({ x: hx, y: hy, vx: Math.cos(ra) * 960, vy: Math.sin(ra) * 960, until: now + 1500 });
              me.actUntil = Math.max(me.actUntil, now + 180);
            } else {
              stagger(now, 850);
              burst(hx, hy, 14, 1.1);
              hurtKnight(hy < me.y - BODY.head * s ? w.head : w.dmg, hx, hy, dir, now);
            }
          } else if (now < me.invulnUntil || (!pierce && (shielded || me.act === 'spin'))) {
            ricochet(hx, hy, now);
            if (shielded && w.breaks) { stagger(now, 700); burst(hx, hy, 10, 0.9); }
          } else {
            hurtKnight(hy < me.y - BODY.head * s ? w.head : w.dmg, hx, hy, dir, now);
            if (w.breaks || pierce) stagger(now);
          }
        }
      }
      tracers.push({ x0: m.x, y0: m.y, x1: ex, y1: ey, until: now + (pierce ? 160 : 45), thick: pierce });
      if (pierce) {
        // a sniper round goes through everything in its way
        for (let d = 160, n = 0; d < dist && n < 4; d += 280, n++) damageAt(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, 'hole', dir, a, 0.9);
      } else if (!onKnight && (w.kind !== 'pellets' || Math.random() < 0.35)) {
        damageAt(ex, ey, 'hole', dir, a, w.kind === 'pellets' ? 0.6 : 0.45);
        burst(ex, ey, 2, 0.4);
      }
      return onKnight;
    };

    const explode = (x, y, now, w = WEAPON.rpg) => {
      burst(x, y, 40, 1.7);
      shake = Math.max(shake, 0.45);
      blasts.push({ x, y, at: now, r: w.radius });
      playSfx('explosion', { pan: panAt(x) });
      if (phase === 'fighting' && !me.dead) {
        const k = knightBox();
        const cx = clamp(x, k.l, k.r);
        const cy = clamp(y, k.t, k.b);
        const d = Math.hypot(x - cx, y - cy);
        if (d < w.radius && now >= me.invulnUntil && me.act !== 'roll') {
          const guarded = me.state === 'block' && (x - me.x) * me.dir > 0;
          const dmg = Math.max(2, Math.round(w.dmg * (1 - (d / w.radius) * 0.5) * (guarded ? 0.5 : 1)));
          hurtKnight(dmg, cx, cy, Math.sign(me.x - x) || 1, now);
          stagger(now, 800);
          shove(Math.sign(me.x - x) || 1, 18);
        }
      }
      // the soldier is thrown, not hurt: a rocket jump
      const pc = { x: pl.x, y: pl.y - 12 * s };
      const pd = Math.hypot(pc.x - x, pc.y - y);
      if (pl.active && !pl.dead && pd < w.radius * 1.1) {
        const f = 1 - pd / (w.radius * 1.1);
        pl.on = null;
        pl.vx += Math.sign(pc.x - x || pl.dir) * 520 * f;
        pl.vy = Math.min(pl.vy, -(500 + 900 * f));
        pl.airJumps = 1;
      }
      // the page
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const r = i ? w.radius * (0.45 + Math.random() * 0.3) : 0;
        damageAt(x + Math.cos(ang) * r, y + Math.sin(ang) * r, i ? 'crack' : 'bolt', Math.cos(ang) >= 0 ? 1 : -1, ang, 1.7);
      }
    };

    // a bolt, puff or grenade touching the knight: shield, spin and dodges still count
    const projectileHit = (w, x, y, vx, now, { wraps = false, dmg = null } = {}) => {
      if (phase !== 'fighting' || me.dead || me.act === 'roll') return false;
      const k = knightBox();
      if (x < k.l || x > k.r || y < k.t || y > k.b) return false;
      const dir = Math.sign(vx) || 1;
      const head = y < me.y - BODY.head * s;
      const shielded = me.state === 'block' && dir * me.dir < 0;
      if (now < me.invulnUntil || (!wraps && (shielded || me.act === 'spin'))) {
        if (!wraps) ricochet(x, y, now);
        return true;
      }
      hurtKnight(dmg ?? (head ? w.head : w.dmg), x, y, dir, now);
      return true;
    };
    // the first platform line crossed going down between two points, if any
    const lineBelow = (x, y0, y1) => {
      for (const p of platforms) {
        if (x < p.x0 || x > p.x1) continue;
        const h = heightAt(p, x);
        if (y0 <= h && y1 >= h) return { p, h };
      }
      return null;
    };

    // a katana cut: three in a row, the third heavier
    const slash = (now) => {
      const w = WEAPON.katana;
      const st = fight.get();
      gun.combo = now - gun.lastSwing < 700 ? (gun.combo % 3) + 1 : 1;
      gun.lastSwing = now;
      const big = gun.combo === 3;
      [gun.swingFrom, gun.swingTo] = gun.combo === 2 ? [0.9, -1.9] : big ? [-2.5, 1.3] : [-1.9, 0.9];
      gun.swingUntil = now + SWING_MS * (big ? 1.4 : 1);
      gun.next = now + w.rate * (big ? 1.7 : 1);
      pl.parryUntil = now + 180;
      pl.vx += pl.dir * (big ? 380 : 200); // a step into the cut
      if (!pl.on && pl.vy > 0) pl.vy = Math.min(pl.vy, 60); // and a moment of hang time in the air
      const sh = shoulder();
      const c = { x: sh.x + Math.cos(gun.ang) * 14 * s, y: sh.y + Math.sin(gun.ang) * 14 * s };
      const r = (big ? 17 : 14) * s;
      const box = { l: c.x - r, r: c.x + r, t: c.y - r, b: c.y + r };
      gun.arc = { x: sh.x, y: sh.y, from: gun.swingFrom, to: gun.swingTo, ang: gun.ang, flip: gun.flip, until: now + 130, big };
      playSfx('katana', { combo: gun.combo, pan: panAt(pl.x) });
      // daggers are knocked out of the air
      for (let i = daggers.length - 1; i >= 0; i--) {
        const d = daggers[i];
        if (d.x > box.l && d.x < box.r && d.y > box.t && d.y < box.b) {
          burst(d.x, d.y, 5, 0.6);
          daggers.splice(i, 1);
        }
      }
      // sword waves are cut in two
      for (let i = waves.length - 1; i >= 0; i--) {
        const wv = waves[i];
        if (overlap(box, { l: wv.x - 4 * s, r: wv.x + 4 * s, t: wv.y - 6 * s, b: wv.y + 6 * s })) {
          burst(wv.x, wv.y, 10, 0.9);
          waves.splice(i, 1);
        }
      }
      // reflected counter-bolts can also be sliced out of the air
      for (let i = reflected.length - 1; i >= 0; i--) {
        const rb = reflected[i];
        if (rb.x > box.l && rb.x < box.r && rb.y > box.t && rb.y < box.b) {
          burst(rb.x, rb.y, 7, 0.8);
          reflected.splice(i, 1);
        }
      }
      let hit = false;
      if (phase === 'fighting' && !me.dead && overlap(box, knightBox())) {
        hit = true;
        const k = knightBox();
        const hx = clamp(c.x, k.l, k.r);
        const hy = clamp(c.y, k.t, k.b);
        const shielded = me.state === 'block' && (pl.x - me.x) * me.dir > 0;
        if (me.act === 'counter' && !big) {
          ricochet(hx, hy, now);
        } else if (shielded || now < me.invulnUntil) {
          ricochet(hx, hy, now);
          if (big && (shielded || me.act === 'counter')) stagger(now, 700);
        } else {
          if (me.act === 'counter' && big) stagger(now, 800);
          hurtKnight(big ? w.finisher : w.dmg, hx, hy, pl.dir, now);
          if (big) { stagger(now); shove(pl.dir, 12); }
        }
      }
      if (!hit) damageAt(c.x + pl.dir * r * 0.4, c.y, 'slash', pl.dir, gun.ang + gun.flip * 0.6, 0.7);
      fight.set({ shots: st.shots + 1 });
    };

    const makeBoltPoints = (x0, y0, x1, y1, jitter = 12, segs = 10) => {
      const pts = [{ x: x0, y: y0 }];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const off = (Math.random() * 2 - 1) * jitter;
        pts.push({ x: x0 + dx * t + nx * off, y: y0 + dy * t + ny * off });
      }
      pts.push({ x: x1, y: y1 });
      return pts;
    };

    const fireBlackHole = (w, m, base, dist, now) => {
      // it always opens in the middle of the screen: the whole page is its to eat
      const tx = window.scrollX + vw / 2;
      const ty = window.scrollY + vh / 2;
      const to = Math.atan2(ty - m.y, tx - m.x);
      const travel = Math.hypot(tx - m.x, ty - m.y);
      const speed = Math.max(540, travel / 0.55);
      blackholes.push({
        id: ++bhId,
        fed: 0,
        x: m.x,
        y: m.y,
        tx,
        ty,
        vx: Math.cos(to) * speed,
        vy: Math.sin(to) * speed,
        travelLeft: travel,
        open: false,
        openedAt: 0,
        until: now + 5000,
        nextTick: 0,
        radius: w.radius,
        duration: w.duration,
        dmg: w.dmg,
        collapseDmg: w.collapseDmg,
        seen: false,
        // how this one looks: disk tilt on screen, how far above it we see, which way it turns
        roll: (Math.random() - 0.5) * 0.5,
        tilt: 0.1 + Math.random() * 0.1,
        spin: Math.cos(base) >= 0 ? 1 : -1,
      });
      pl.vx -= Math.cos(base) * 110;
      shake = Math.max(shake, 0.22);
      burst(m.x, m.y, 8, 0.7);
    };

    const fireRailgun = (w, m, base, charge, now) => {
      const full = charge >= 0.72;
      const len = 2000;
      playSfx('railgun', { full, pan: panAt(m.x) });
      const x1 = m.x + Math.cos(base) * len;
      const y1 = m.y + Math.sin(base) * len;
      const dir = Math.sign(x1 - m.x) || 1;
      if (phase === 'fighting' && !me.dead && me.act !== 'roll') {
        const k = knightBox();
        const t = segmentHits(m.x, m.y, x1, y1, k.l, k.t, k.r, k.b);
        if (t >= 0) {
          const hx = m.x + (x1 - m.x) * t;
          const hy = m.y + (y1 - m.y) * t;
          const head = hy < me.y - BODY.head * s;
          if (now < me.invulnUntil) {
            ricochet(hx, hy, now);
          } else {
            const dmg = full ? (head ? w.chargedHead : w.chargedDmg) : (head ? w.head : w.dmg);
            if (full) {
              stagger(now, 900);
              shove(dir, 22);
              burst(hx, hy, 22, 1.4);
            } else {
              stagger(now, 450);
              burst(hx, hy, 10, 0.9);
            }
            hurtKnight(dmg, hx, hy, dir, now);
          }
        }
      }
      // vaporize projectiles along the rail beam
      for (let i = daggers.length - 1; i >= 0; i--) {
        const d = daggers[i];
        if (segmentHits(m.x, m.y, x1, y1, d.x - 14, d.y - 14, d.x + 14, d.y + 14) >= 0) {
          burst(d.x, d.y, 4, 0.5);
          daggers.splice(i, 1);
        }
      }
      tracers.push({ x0: m.x, y0: m.y, x1, y1, until: now + (full ? 260 : 140), thick: true });
      bolts.push({
        pts: makeBoltPoints(m.x, m.y, m.x + Math.cos(base) * Math.min(1200, len), m.y + Math.sin(base) * Math.min(1200, len), full ? 9 : 4, full ? 18 : 10),
        until: now + (full ? 220 : 120),
        thick: full,
      });
      if (full) {
        pl.vx -= Math.cos(base) * 320;
        if (!pl.on) pl.vy -= Math.sin(base) * 160;
        shake = Math.max(shake, 0.45);
        for (let d = 140, n = 0; d < 1400 && n < 5; d += 260, n++) {
          damageAt(m.x + Math.cos(base) * d, m.y + Math.sin(base) * d, n % 2 ? 'crack' : 'hole', dir, base, 1.3);
        }
      } else {
        shake = Math.max(shake, 0.18);
        for (let d = 200, n = 0; d < 900 && n < 2; d += 340, n++) {
          damageAt(m.x + Math.cos(base) * d, m.y + Math.sin(base) * d, 'hole', dir, base, 0.8);
        }
      }
    };

    const releaseRailgun = (now) => {
      const w = weapon();
      if (w.kind !== 'railgun' || !gun.chargeStart) return;
      const st = fight.get();
      const charge = clamp((now - gun.chargeStart) / w.chargeMs, 0, 1);
      gun.chargeStart = 0;
      stopChargeLoop();
      if (st.reloading || st.ammo <= 0 || pl.dead) return;
      const m = gunPoint(w.muzzle[0], w.muzzle[1], now);
      const t0 = aimPage();
      const base = Math.atan2(t0.y - m.y, t0.x - m.x);
      gun.next = now + w.rate;
      gun.recoil = charge >= 0.72 ? 1.5 : 0.9;
      gun.flash = now + 95;
      fireRailgun(w, m, base, charge, now);
      fight.set({ ammo: st.ammo - 1, shots: st.shots + 1 });
      if (st.ammo - 1 <= 0) startReload(now);
    };

    const fireTesla = (w, m, base, now) => {
      let tx = m.x + Math.cos(base) * w.range * 0.75;
      let ty = m.y + Math.sin(base) * w.range * 0.75;
      let hitKnight = false;
      if (phase === 'fighting' && !me.dead && me.act !== 'roll') {
        const kx = me.x;
        const ky = me.y - 16 * s;
        const kd = Math.hypot(kx - m.x, ky - m.y);
        const ka = Math.atan2(ky - m.y, kx - m.x);
        const diff = Math.abs(Math.atan2(Math.sin(ka - base), Math.cos(ka - base)));
        if (kd <= w.range && diff <= 0.55) {
          tx = kx;
          ty = ky;
          hitKnight = true;
        }
      }
      // zap incoming daggers and reflected bolts near the arc
      for (let i = daggers.length - 1; i >= 0; i--) {
        const d = daggers[i];
        if (segmentHits(m.x, m.y, tx, ty, d.x - 36, d.y - 36, d.x + 36, d.y + 36) >= 0) {
          burst(d.x, d.y, 5, 0.6);
          bolts.push({ pts: makeBoltPoints(m.x, m.y, d.x, d.y, 8, 6), until: now + 90, thick: false });
          daggers.splice(i, 1);
        }
      }
      for (let i = reflected.length - 1; i >= 0; i--) {
        const rb = reflected[i];
        if (segmentHits(m.x, m.y, tx, ty, rb.x - 36, rb.y - 36, rb.x + 36, rb.y + 36) >= 0) {
          burst(rb.x, rb.y, 5, 0.6);
          reflected.splice(i, 1);
        }
      }
      bolts.push({ pts: makeBoltPoints(m.x, m.y, tx, ty, 13, 10), until: now + 115, thick: false });
      bolts.push({ pts: makeBoltPoints(m.x, m.y, tx, ty, 8, 7), until: now + 80, thick: false });
      if (hitKnight) {
        const dir = Math.sign(me.x - m.x) || 1;
        const overload = (gun.shockHits + 1) % 5 === 0;
        if (me.act === 'counter' && !overload && now >= me.invulnUntil) {
          ricochet(tx, ty, now);
          const ra = Math.atan2(pl.y - 14 * s - ty, pl.x - tx);
          reflected.push({ x: tx, y: ty, vx: Math.cos(ra) * 920, vy: Math.sin(ra) * 920, until: now + 1400 });
        } else if (now < me.invulnUntil) {
          ricochet(tx, ty, now);
        } else {
          gun.shockHits++;
          const dmg = overload ? w.dmg + 6 : (ty < me.y - BODY.head * s ? w.head : w.dmg);
          hurtKnight(dmg, tx, ty, dir, now);
          if (overload) {
            stagger(now, 650);
            burst(tx, ty, 18, 1.2);
            shake = Math.max(shake, 0.2);
            playSfx('teslaOverload', { pan: panAt(tx) });
          }
        }
      } else {
        burst(tx, ty, 3, 0.5);
      }
    };

    const fireDisc = (w, m, base, now) => {
      const speed = 940;
      discs.push({
        x: m.x,
        y: m.y,
        vx: Math.cos(base) * speed,
        vy: Math.sin(base) * speed,
        bounces: 0,
        maxBounces: w.maxBounces,
        dmg: w.dmg,
        bounceBonus: w.bounceBonus,
        until: now + 3200,
        hitCd: 0,
        trail: [],
      });
      burst(m.x, m.y, 4, 0.5);
    };

    const fire = (now) => {
      const w = weapon();
      if (pl.dead) return;
      if (w.kind === 'blade') { slash(now); return; }
      if (w.kind === 'railgun') return; // handled by charge/release in update & onUp
      const st = fight.get();
      if (st.reloading) return;
      if (st.ammo <= 0) { startReload(now); return; }
      const m = gunPoint(w.muzzle[0], w.muzzle[1], now);
      const t0 = aimPage();
      const base = Math.atan2(t0.y - m.y, t0.x - m.x);
      const dist = Math.max(80, Math.hypot(t0.x - m.x, t0.y - m.y));
      gun.recoil = 1;
      gun.flash = now + (w.kick > 1.5 ? 80 : 50);
      if (w.kick > 1.5) shake = Math.max(shake, 0.06 * w.kick);
      if (w.port) {
        const port = gunPoint(w.port[0], w.port[1], now);
        shells.push({ x: port.x, y: port.y, vx: -pl.dir * (80 + Math.random() * 120), vy: -(220 + Math.random() * 160), life: 0.8, big: w.kind === 'pellets' });
        if (shells.length > 60) shells.shift();
      }
      let shots = 1;
      if (w.kind === 'blackhole') {
        playSfx('blackhole', { pan: panAt(m.x) });
        fireBlackHole(w, m, base, dist, now);
      } else if (w.kind === 'tesla') {
        playSfx('tesla', { pan: panAt(m.x) });
        fireTesla(w, m, base, now);
      } else if (w.kind === 'disc') {
        playSfx('disc', { pan: panAt(m.x) });
        fireDisc(w, m, base, now);
      } else if (w.kind === 'bolt') {
        playSfx('crossbow', { pan: panAt(m.x) });
        arrows.push({ x: m.x, y: m.y, vx: Math.cos(base) * w.speed, vy: Math.sin(base) * w.speed, until: now + 1600 });
      } else if (w.kind === 'flame') {
        playSfx('flame', { pan: panAt(m.x) });
        for (let i = 0; i < 3; i++) {
          const a = base + (Math.random() * 2 - 1) * 0.13;
          const v = 520 + Math.random() * 120;
          // only one puff of each burst can scorch him, the others are fire to look at
          flames.push({ x: m.x, y: m.y, vx: Math.cos(a) * v + pl.vx * 0.5, vy: Math.sin(a) * v, life: w.range / v, max: w.range / v, hot: i === 0 });
        }
        if (flames.length > 140) flames.splice(0, flames.length - 140);
      } else if (w.kind === 'grenade') {
        playSfx('grenadeLaunch', { pan: panAt(m.x) });
        const v = Math.min(w.speed, 260 + dist * 1.1);
        grenades.push({ x: m.x, y: m.y, vx: Math.cos(base) * v, vy: Math.sin(base) * v - 160, at: now + w.fuse, bounces: 0 });
      } else if (w.kind === 'rocket') {
        playSfx('rpg', { pan: panAt(m.x) });
        rockets.push({ x: m.x, y: m.y, vx: Math.cos(base) * ROCKET_V, vy: Math.sin(base) * ROCKET_V, left: dist, a: base });
        pl.vx -= Math.cos(base) * 160; // the backblast
      } else if (w.kind === 'pellets') {
        playSfx('shotgun', { pan: panAt(m.x) });
        shots = w.pellets;
        let hits = 0;
        for (let i = 0; i < w.pellets; i++) {
          if (bullet(w, m, base + (Math.random() * 2 - 1) * w.spread, w.range * (0.85 + Math.random() * 0.3), now)) hits++;
        }
        if (hits >= 4) { stagger(now, 450); shove(Math.sign(me.x - pl.x) || 1, hits * 2.5); }
      } else {
        playSfx(w.id === 'uzi' ? 'uzi' : w.id === 'deagle' ? 'deagle' : w.kind === 'pierce' ? 'sniper' : 'ak', { pan: panAt(m.x) });
        const a = base + (Math.random() * 2 - 1) * gun.bloom;
        gun.bloom = Math.min(w.bloom[2], gun.bloom + w.bloom[1]);
        bullet(w, m, a, w.kind === 'pierce' ? Math.max(dist, 1800) : dist, now);
      }
      fight.set({ ammo: st.ammo - 1, shots: st.shots + shots });
      if (st.ammo - 1 <= 0) startReload(now); // the last round out, the next one in
    };

    // ── the knight in a fight ───────────────────────────────────
    const quake = (x, p, dirs, now, silent = false) => {
      if (!p) return;
      for (const dir of dirs) quakes.push({ x, y: heightAt(p, x), p, dir, speed: me.phase === 3 ? 720 : 560, until: now + 1800, travelled: 0 });
      burst(x, heightAt(p, x), 14, 0.9);
      shake = 0.2;
      if (!silent && fightingNow()) playSfx('knightQuake', { pan: panAt(x) });
    };

    // quiet: damage over time (burning) that is not a hit of its own
    const hurtKnight = (dmg, x, y, dir, now, quiet = false) => {
      if (!Number.isFinite(dmg) || dmg <= 0) return;
      if (me.eaten) return;
      if (!Number.isFinite(dir) || !dir) dir = 1;
      const st = fight.get();
      // a young knight's armour is thinner: your hits count 40% more at level 0, as listed at level 10
      const hp = Math.max(0, st.knightHp - dmg * (1.4 - 0.04 * brain.level));
      if (track) track.hitsTaken = (track.hitsTaken || 0) + dmg;
      fight.set(quiet ? { knightHp: hp } : { knightHp: hp, hits: st.hits + 1 });
      if (!quiet) {
        me.flinch = now + 80;
        hitMark = { until: now + 120, big: dmg > 1 };
        burst(x, y, dmg > 1 ? 8 : 4, 0.7);
        playSfx('hitKnight', { head: y < me.y - BODY.head * s, heavy: dmg >= 5, pan: panAt(x) });
        me.hitTimes.push(now);
      }
      while (me.hitTimes.length && me.hitTimes[0] < now - 900) me.hitTimes.shift();
      if (hp <= 0) {
        me.dead = true;
        me.act = null;
        me.on = null;
        me.vx = dir * 260;
        me.vy = -640;
        me.state = 'hurt';
        burst(x, y, 30, 1.3);
        waves.length = 0;
        quakes.length = 0;
        reflected.length = 0;
        fight.set({ phase: 'won' });
        return;
      }
      // a new phase: he roars, shakes off the damage and the line shakes with him
      const next = phaseFor(hp);
      if (next > me.phase) {
        me.phase = next;
        fight.set({ knightPhase: next });
        me.act = 'roar';
        me.actUntil = now + 1200;
        me.invulnUntil = now + 1200;
        me.state = 'victory';
        me.bangUntil = now + 1200;
        me.hitTimes = [];
        if (me.on) quake(me.x, me.on, [-1, 1], now, true);
        playSfx('knightRoar', { pan: panAt(me.x) });
        flash();
        return;
      }
      if (me.on && !me.act) me.x = clamp(me.x + dir * 2, me.on.x0 + 8, me.on.x1 - 8);
      const canGuard = me.on && (!me.act || me.act === 'recover');
      if (canGuard && me.hitTimes.length >= (brain.rush > 1.2 ? 3 : 4)) {
        if (can('counter') && now > me.counterReady && Math.random() < brain.counter) {
          me.act = 'counter';
          me.actUntil = now + 680;
          me.counterReady = now + (3800 - 1100 * brain.iq) * rage();
          me.dir = pl.x >= me.x ? 1 : -1;
          me.state = 'block';
          me.hitTimes = [];
        } else if (now > me.guardReady) {
          me.act = 'guard';
          me.actUntil = now + 850 + Math.random() * 550;
          me.guardReady = now + 2600 * rage();
          me.state = 'block';
        }
      }
    };

    // a cut, thrust, slam or spin: does it reach the soldier?
    const strike = (box, dmg, now, melee = true) => {
      if (!overlap(box, playerBox())) return;
      // a katana cut that meets his steel turns it aside
      if (melee && now < pl.parryUntil && (me.x - pl.x) * pl.dir > 0) { parry(now); return; }
      hurtPlayer(dmg, me.x, now);
    };
    const parry = (now) => {
      pl.parryUntil = 0;
      if (track) track.parries++;
      pl.invulnUntil = Math.max(pl.invulnUntil, now + 350);
      const x = (me.x + pl.x) / 2;
      const y = pl.y - 16 * s;
      burst(x, y, 16, 1.2);
      shake = Math.max(shake, 0.2);
      playSfx('parry', { pan: panAt(x) });
      gun.parryAt = now;
      gun.parryX = x;
      gun.parryY = y;
      me.act = 'recover';
      me.actUntil = now + 850;
      me.state = 'hurt';
      me.combo = 0;
      shove(me.dir * -1, 10);
    };
    const markCut = (kind) => {
      const tip = kind === 'thrust'
        ? { x: me.x + me.dir * 21 * s, y: me.y - 14 * s }
        : { x: me.x + me.dir * 16 * s, y: me.y - 16 * s };
      damageAt(tip.x, tip.y, 'slash', me.dir, me.dir > 0 ? 0.6 : 2.5);
    };

    const windup = (act, ms, now) => {
      me.act = act;
      me.actUntil = now + ms;
      me.state = 'windup';
      me.vx = 0;
    };

    const startCombo = (now) => {
      me.combo = me.phase === 1 ? (Math.random() < 0.5 ? 1 : 2) : me.phase === 2 ? 2 + (Math.random() < 0.4 ? 1 : 0) : 3;
      const ms = 430 * rage();
      // A feint: the blade flashes when a cut would normally fall, then it falls later.
      // He learns it against soldiers who parry.
      const feint = !can('feint') ? 0 : weapon().kind === 'blade' ? Math.max(brain.feint, 0.12 + 0.3 * brain.iq) : brain.feint;
      if (Math.random() < feint) {
        me.feint = now + ms;
        windup('windup', ms + 300 + Math.random() * 150, now);
      } else {
        me.feint = 0;
        windup('windup', ms, now);
      }
    };

    // ── his newer moves ─────────────────────────────────────────
    const startRoll = (dir, now) => {
      me.act = 'roll';
      me.actUntil = now + 260;
      me.rollDir = dir;
      me.dir = dir;
      me.rollReady = now + 1600 - 650 * brain.iq;
      me.state = 'sit';
    };
    const startBash = (now) => {
      windup('bash-windup', 190 * rage() + 50, now);
      me.state = 'block';
      me.bashReady = now + 2400 * rage();
    };
    const startRise = (now) => {
      windup('rise-windup', 240 * rage(), now);
      me.riseReady = now + 1700 * rage();
    };
    // 1. Shadow-Blink Backstab: telegraphs a dashed shadow destination, then blinks behind you and cuts
    const startBlink = (now, destX, destLine) => {
      const line = destLine || me.on;
      if (!line) return;
      const clampedX = clamp(destX, line.x0 + 14, line.x1 - 14);
      me.blinkFrom = { x: me.x, y: me.y };
      me.blinkTo = { x: clampedX, y: heightAt(line, clampedX), line };
      me.blinkReady = now + (3400 - 1100 * brain.iq) * rage();
      windup('blink-windup', 280 * rage(), now);
      me.state = 'sit';
      playSfx('knightTelegraph', { pan: panAt(me.x) });
    };
    // 2. Void Lance: locks horizontal telegraph across the platform, then rockets straight through
    const startLance = (now) => {
      const p = me.on;
      if (!p) return;
      me.dir = pl.x >= me.x ? 1 : -1;
      me.target = me.dir > 0 ? p.x1 - 10 : p.x0 + 10;
      me.lanceReady = now + (3600 - 800 * brain.iq) * rage();
      windup('lance-windup', 350 * rage(), now);
      me.state = 'thrust';
      playSfx('knightTelegraph', { pan: panAt(me.x) });
    };
    // 3. Radiant Counter-Stance: bounces incoming bullets back as counter-bolts
    const startCounter = (now) => {
      me.act = 'counter';
      me.actUntil = now + 680;
      me.dir = pl.x >= me.x ? 1 : -1;
      me.state = 'block';
      me.counterReady = now + (3800 - 1100 * brain.iq) * rage();
      playSfx('knightCounter', { pan: panAt(me.x) });
    };
    // 4. Diagonal X-Wave: twin criss-crossing crescent waves (triple in Phase 3)
    const startCross = (now) => {
      me.dir = pl.x >= me.x ? 1 : -1;
      me.crossReady = now + 3100 * rage();
      windup('cross-windup', 340 * rage(), now);
    };
    // 5. Meteor Apex Slam: leaps high above predicted spot, hovers briefly, then dives with shockwaves + shrapnel
    const startMeteor = (now, target) => {
      if (!target) return;
      me.act = 'meteor';
      me.meteorDiving = false;
      me.meteorHangUntil = 0;
      me.meteorReady = now + 4600 * rage();
      jumpTo(target, clamp(predict(brain.lead + 0.16), target.x0 + 20, target.x1 - 20), 230);
      me.state = 'windup';
    };
    // where the soldier will be in `lead` seconds, kept on his line
    const predict = (lead) => {
      const x = pl.x + pl.vx * lead;
      const line = pl.on || lineFor(pl.x, pl.y);
      return line ? clamp(x, line.x0 + 10, line.x1 - 10) : x;
    };
    const laserOnMe = () => {
      if (!pointer) return false;
      const a = aimPage();
      return Math.abs(a.x - me.x) < 65 && a.y > me.y - 42 * s && a.y < me.y + 12;
    };
    const rocketThreat = () => [...rockets, ...grenades].find((r) => {
      if (r.seen) return false;
      const dx = me.x - r.x;
      const near = Math.hypot(dx, me.y - 14 * s - r.y) < 350 && Math.sign(dx) === Math.sign(r.vx);
      if (near) r.seen = true; // he decides once per rocket
      return near;
    });
    const threatBlackHole = () => blackholes.find((bh) => {
      const dist = Math.hypot(me.x - bh.x, me.y - 14 * s - bh.y);
      return dist < bh.radius + 95;
    });
    const threatDisc = () => discs.find((d) => {
      const dx = me.x - d.x;
      const dy = me.y - 14 * s - d.y;
      const dist = Math.hypot(dx, dy);
      return dist < 240 && (dist < 100 || dx * d.vx + dy * d.vy > 0);
    });
    const chargingRailgun = (now) => weapon().kind === 'railgun' && gun.chargeStart > 0 && now - gun.chargeStart > 210;
    // No progress toward the soldier for a while: leap straight at his line,
    // and if that keeps failing, come back in from the top of the screen.
    const unstick = (now) => {
      const d = Math.hypot(pl.x - me.x, pl.y - me.y);
      // progress is his own: moving 40px, or being close enough to fight
      if (d < 130 || !me.anchor || Math.hypot(me.x - me.anchor.x, me.y - me.anchor.y) > 40) {
        me.anchor = { x: me.x, y: me.y };
        me.progressAt = now;
        return false;
      }
      if (now - me.progressAt < 1500) return false;
      me.anchor = null;
      me.progressAt = now;
      me.unsticks = me.unsticks.filter((t) => t > now - 6000);
      me.unsticks.push(now);
      if (me.unsticks.length >= 3) {
        me.unsticks = [];
        dropIn(now);
        return true;
      }
      const target = lineFor(pl.x, pl.y);
      if (!target) return false;
      jumpTo(target, clamp(pl.x - Math.sign(pl.x - me.x || 1) * 40, target.x0 + 20, target.x1 - 20), 90);
      return true;
    };

    const stepAct = (now, dt) => {
      if (!me.act) return;
      const p = me.on;
      if (me.act === 'roar') {
        me.state = 'victory';
        if (now >= me.actUntil) {
          me.act = null;
          me.attackReady = now + 200;
        }
        return;
      }
      if (me.act === 'counter') {
        me.dir = pl.x >= me.x ? 1 : -1;
        me.state = 'block';
        if (Math.abs(pl.x - me.x) < 15 * s && Math.abs(pl.y - me.y) < 28 * s) { startCombo(now); return; }
        if (now >= me.actUntil) {
          me.act = null;
          me.state = 'stand';
          if (can('lance') && Math.abs(pl.x - me.x) < 260 && Math.abs(pl.y - me.y) < 40 && now > me.lanceReady) startLance(now);
        }
        return;
      }
      if (me.act === 'lance') {
        const before = me.x;
        me.x = clamp(me.x + me.dir * (me.phase === 3 ? 1520 : 1380) * dt, p.x0 + 8, p.x1 - 8);
        me.state = 'thrust';
        me.trail.push({ x: me.x, y: me.y, until: now + 130, dir: me.dir });
        strike(ahead(-2, 24, 24, 2), 1, now);
        if (Math.random() < 0.35) damageAt(me.x, me.y - 12 * s, 'slash', me.dir, 0, 0.55);
        const arrived = (me.target - me.x) * me.dir <= 0 || me.x === before;
        if (arrived || now >= me.actUntil) {
          markCut('thrust');
          burst(me.x + me.dir * 12 * s, me.y - 12 * s, 8, 0.7);
          me.act = 'recover';
          me.actUntil = now + 380 * rage();
          me.state = 'stand';
        }
        return;
      }
      if (me.act === 'guard') {
        me.dir = pl.x >= me.x ? 1 : -1;
        if (Math.abs(pl.x - me.x) < 16 * s && Math.abs(pl.y - me.y) < 30 * s) { startCombo(now); return; }
        me.x = clamp(me.x + me.dir * 70 * dt, p.x0 + 8, p.x1 - 8);
        me.state = 'block';
        if (now >= me.actUntil) {
          me.act = null;
          // from the second phase on, lowering the shield is the start of a charge
          if (me.phase >= 2) { windup('lunge-windup', 220, now); me.target = pl.x; }
          else me.state = 'stand';
        }
        return;
      }
      if (me.act === 'lunge') {
        const before = me.x;
        me.x = clamp(me.x + me.dir * (me.phase === 3 ? 1150 : 980) * dt, p.x0 + 8, p.x1 - 8);
        strike(ahead(0, 22, 24, 4), 1, now);
        const arrived = (me.target - me.x) * me.dir <= 0 || me.x === before;
        if (arrived || now >= me.actUntil) {
          markCut('thrust');
          me.act = 'recover';
          me.actUntil = now + 420 * rage();
          me.state = 'stand';
        }
        return;
      }
      if (me.act === 'roll') {
        me.x = clamp(me.x + me.rollDir * 760 * dt, p.x0 + 8, p.x1 - 8);
        me.state = 'sit';
        me.trail.push({ x: me.x, y: me.y, until: now + 110, dir: me.rollDir });
        if (now >= me.actUntil) {
          me.act = 'recover';
          me.actUntil = now + 120;
          me.state = 'stand';
          me.dir = pl.x >= me.x ? 1 : -1;
        }
        return;
      }
      if (me.act === 'bash') {
        me.x = clamp(me.x + me.dir * 820 * dt, p.x0 + 8, p.x1 - 8);
        me.state = 'block';
        // a shield cannot be parried: it shoves the soldier off his feet
        if (overlap(ahead(-2, 14, 28, 0), playerBox()) && hurtPlayer(1, me.x, now)) {
          pl.vx = me.dir * 780;
          pl.vy = -460;
        }
        if (now >= me.actUntil) {
          me.act = 'recover';
          me.actUntil = now + 380 * rage();
          me.state = 'stand';
        }
        return;
      }
      if (me.act === 'spin') {
        me.x = clamp(me.x + Math.sign(pl.x - me.x) * 300 * dt, p.x0 + 8, p.x1 - 8);
        if (now > me.spinFlip) {
          me.spinFlip = now + 70;
          me.dir = -me.dir;
          me.state = me.state === 'slash' ? 'windup' : 'slash';
          if (Math.random() < 0.3) damageAt(me.x + me.dir * 14 * s, me.y - 12 * s, 'slash', me.dir, me.dir > 0 ? 0.3 : 2.8, 0.5);
        }
        strike({ l: me.x - 16 * s, r: me.x + 16 * s, t: me.y - 26 * s, b: me.y }, 1, now);
        if (now >= me.actUntil) {
          me.act = 'recover';
          me.actUntil = now + 650; // dizzy: the moment to punish him
          me.state = 'stand';
        }
        return;
      }
      if (now < me.actUntil) return;
      switch (me.act) {
        case 'windup':
          me.act = 'slash';
          me.actUntil = now + 140;
          me.state = 'slash';
          me.dir = pl.x >= me.x ? 1 : -1;
          strike(ahead(-2, 19, 31, -2), 1, now);
          markCut('slash');
          playSfx('knightSwing', { pan: panAt(me.x) });
          break;
        case 'slash':
          me.combo--;
          if (me.combo > 0) {
            // step in and cut again, quicker
            me.dir = pl.x >= me.x ? 1 : -1;
            me.x = clamp(me.x + me.dir * 7 * s, p.x0 + 8, p.x1 - 8);
            windup('windup', 220 * rage(), now);
          } else {
            me.act = 'recover';
            me.actUntil = now + 320 * rage();
            me.state = 'stand';
          }
          break;
        case 'lunge-windup':
          me.act = 'lunge';
          me.actUntil = now + 450;
          me.state = 'thrust';
          me.dir = me.target >= me.x ? 1 : -1;
          break;
        case 'wave-windup': {
          me.act = 'recover';
          me.actUntil = now + 380 * rage();
          me.state = 'slash';
          me.dir = pl.x >= me.x ? 1 : -1;
          const speed = me.phase === 3 ? 700 : 600;
          waves.push({ x: me.x + me.dir * 14 * s, y: me.y - 16 * s, vx: me.dir * speed, until: now + 1800 });
          // the last stand throws a second, low wave: jump the low one, dash through the high one
          if (me.phase === 3) waves.push({ x: me.x + me.dir * 4 * s, y: me.y - 5 * s, vx: me.dir * speed * 0.85, until: now + 1900 });
          playSfx('knightWave', { pan: panAt(me.x) });
          break;
        }
        case 'bash-windup':
          me.act = 'bash';
          me.actUntil = now + 170;
          me.dir = pl.x >= me.x ? 1 : -1;
          me.state = 'block';
          break;
        case 'rise-windup':
          me.act = 'rise';
          me.vy = -Math.sqrt(2 * G * (clamp(me.y - pl.y, 60, 230) + 50));
          me.vx = clamp((pl.x - me.x) * 2.5, -300, 300);
          me.on = null;
          me.state = 'slash';
          playSfx('knightSwing', { pan: panAt(me.x) });
          break;
        case 'dagger-windup': {
          // three daggers in a fan, thrown where the soldier is about to be
          const tx = predict(brain.lead + 0.2);
          const ty = pl.y - 14 * s;
          me.dir = tx >= me.x ? 1 : -1;
          const ox = me.x + me.dir * 10 * s;
          const oy = me.y - 18 * s;
          const base = Math.atan2(ty - oy, tx - ox) - 0.04 * Math.sign(Math.cos(Math.atan2(ty - oy, tx - ox)));
          for (const k of me.phase === 3 ? [-2, -1, 0, 1, 2] : [-1, 0, 1]) {
            const a = base + k * 0.12;
            daggers.push({ x: ox, y: oy, vx: Math.cos(a) * 840, vy: Math.sin(a) * 840, until: now + 1500 });
          }
          playSfx('knightDagger', { pan: panAt(me.x) });
          me.act = 'recover';
          me.actUntil = now + 380 * rage();
          me.state = 'thrust';
          break;
        }
        case 'rain-windup': {
          // swords fall from the top of the screen where the soldier is heading
          const cx = predict(brain.lead + 0.3);
          const n = me.phase === 3 ? 7 : 5;
          for (let i = 0; i < n; i++) {
            const x = clamp(cx + (i - (n - 1) / 2) * 64 + (Math.random() - 0.5) * 20, 20, root.clientWidth - 20);
            const ground = platforms.find((q) => !q.floor && x >= q.x0 && x <= q.x1 && heightAt(q, x) >= pl.y - 50);
            swords.push({
              x,
              ground: ground ? heightAt(ground, x) : pl.y,
              fallAt: now + 520 + i * 110,
              y: 0,
              stuck: 0,
            });
          }
          me.act = 'recover';
          me.actUntil = now + 500;
          me.rainReady = now + 7500;
          me.state = 'victory';
          break;
        }
        case 'spin-windup':
          me.act = 'spin';
          me.actUntil = now + 1300;
          me.spinFlip = 0;
          break;
        case 'blink-windup': {
          const dest = me.blinkTo;
          const freshLine = dest?.line
            ? (platforms.find((q) => q.el === dest.line.el && q.edge === dest.line.edge) || lineFor(pl.x, pl.y) || me.on)
            : null;
          if (dest && freshLine) {
            burst(me.x, me.y - 14 * s, 10, 0.8);
            me.trail.push({ x: me.x, y: me.y, until: now + 240, dir: me.dir });
            me.on = freshLine;
            me.x = clamp(dest.x, freshLine.x0 + 10, freshLine.x1 - 10);
            me.y = heightAt(freshLine, me.x);
            me.dir = pl.x >= me.x ? 1 : -1;
            burst(me.x, me.y - 14 * s, 12, 0.9);
            me.act = 'blink-strike';
            me.actUntil = now + 150;
            me.state = 'slash';
            strike(ahead(-4, 21, 31, -2), 1, now);
            markCut('slash');
            playSfx('knightBlink', { pan: panAt(me.x) });
          } else {
            me.act = null;
            me.state = 'stand';
          }
          me.blinkTo = null;
          me.blinkFrom = null;
          break;
        }
        case 'blink-strike':
          me.act = 'recover';
          me.actUntil = now + 260 * rage();
          me.state = 'stand';
          break;
        case 'lance-windup':
          me.act = 'lance';
          me.actUntil = now + 420;
          me.state = 'thrust';
          me.dir = me.target >= me.x ? 1 : -1;
          playSfx('knightLance', { pan: panAt(me.x) });
          break;
        case 'cross-windup': {
          me.act = 'recover';
          me.actUntil = now + 340 * rage();
          me.state = 'slash';
          me.dir = pl.x >= me.x ? 1 : -1;
          const speed = me.phase === 3 ? 680 : 580;
          waves.push({ x: me.x + me.dir * 12 * s, y: me.y - 16 * s, vx: me.dir * speed, vy: -175, until: now + 1700 });
          waves.push({ x: me.x + me.dir * 12 * s, y: me.y - 14 * s, vx: me.dir * speed, vy: 175, until: now + 1700 });
          if (me.phase === 3) {
            waves.push({ x: me.x + me.dir * 14 * s, y: me.y - 15 * s, vx: me.dir * speed * 1.08, vy: 0, until: now + 1800 });
          }
          burst(me.x + me.dir * 12 * s, me.y - 15 * s, 8, 0.7);
          playSfx('knightWave', { pan: panAt(me.x) });
          break;
        }
        default:
          me.attackReady = Math.max(me.attackReady, now + 250 * rage());
          me.act = null;
          me.state = 'stand';
      }
    };

    // the line the soldier stands on, or the closest one near/under him
    const lineFor = (x, y) => {
      if (pl.on) return pl.on;
      const under = platforms.filter((p) => x >= p.x0 - 30 && x <= p.x1 + 30 && heightAt(p, x) >= y - 16);
      if (under.length && under[0].y - y < 320) return under[0];
      const near = platforms
        .filter((p) => !p.floor && Math.abs(p.y - y) < 280)
        .sort((a, b) => (Math.abs(a.y - y) + Math.min(Math.abs(a.x0 - x), Math.abs(a.x1 - x)) * 0.2)
          - (Math.abs(b.y - y) + Math.min(Math.abs(b.x0 - x), Math.abs(b.x1 - x)) * 0.2));
      return near[0] || under[0] || platforms[platforms.length - 1] || null;
    };

    const hunt = (dt, now) => {
      const p = me.on;
      const B = brain;
      const dx = pl.x - me.x;
      const adx = Math.abs(dx);
      const above = me.y - pl.y; // > 0 when the soldier is higher
      const level = Math.abs(above) < 40;
      const speed = (250 + 380 * (1 - rage())) * (1 + 0.15 * B.iq);
      const roll = (rate) => Math.random() < dt * rate * B.react; // each move rolls its own die
      const held = weapon();
      me.dir = dx >= 0 ? 1 : -1;
      if (pl.dead) { me.state = 'victory'; return; }
      if (unstick(now)) return;

      // evade black holes immediately with Blink or Roll
      const bh = threatBlackHole();
      if (bh) {
        const away = Math.sign(me.x - bh.x) || -me.dir;
        if (can('blink') && now > me.blinkReady && Math.random() < Math.max(0.55, B.blink)) {
          const target = lineFor(pl.x, pl.y) || p;
          const behindX = pl.x - pl.dir * 26 * s;
          startBlink(now, Math.hypot(behindX - bh.x, heightAt(target, behindX) - bh.y) > bh.radius + 70 ? behindX : me.x + away * 220, target);
          return;
        }
        if (can('roll') && now > me.rollReady) {
          startRoll(away, now);
          return;
        }
      }

      // dodge: a rocket, bouncing disc, charging railgun, or sniper laser resting on him
      if (can('roll') && (now > me.rollReady || now > me.blinkReady)) {
        const threat = rocketThreat();
        if (threat && Math.random() < B.dodge) {
          if (now > me.rollReady) { startRoll(Math.sign(me.x - threat.x) || -me.dir, now); return; }
        }
        const dThreat = threatDisc();
        if (dThreat && Math.random() < B.dodge * 0.9) {
          if (now > me.rollReady) { startRoll(Math.sign(me.x - dThreat.x) || -me.dir, now); return; }
        }
        if (chargingRailgun(now) && Math.random() < B.dodge) {
          const target = lineFor(pl.x, pl.y) || p;
          if (can('blink') && now > me.blinkReady && Math.random() < B.blink) {
            startBlink(now, pl.x - pl.dir * 24 * s, target);
            return;
          }
          if (now > me.rollReady) { startRoll(Math.random() < 0.55 ? me.dir : -me.dir, now); return; }
        }
        if (held.kind === 'pierce' && !fight.get().reloading && laserOnMe() && now > gun.next - 400 && roll(B.dodge * 1.4)) {
          if (now > me.rollReady) { startRoll(Math.random() < 0.6 ? me.dir : -me.dir, now); return; }
        }
      }

      // punish reloading aggressively with Shadow-Blink or Void Lance!
      if (fight.get().reloading && B.level >= 6 && adx > 90 && adx < 560) {
        const target = lineFor(pl.x, pl.y);
        if (target && can('blink') && now > me.blinkReady && roll(1.6 + B.blink * 2.4)) {
          startBlink(now, pl.x - pl.dir * 20 * s, target);
          return;
        }
        if (level && can('lance') && now > me.lanceReady && roll(1.8 * B.rush)) {
          startLance(now);
          return;
        }
      }

      // proactive Radiant Counter-Stance when soldier sprays rapid-fire weapons at mid-range
      if (Math.abs(above) < 160 && ['auto', 'pellets', 'tesla', 'semi'].includes(held.kind) && (gun.firing || controls.fire) && adx > 75 && adx < 420 && can('counter') && now > me.counterReady && roll(0.45 + B.counter * 1.3)) {
        startCounter(now);
        return;
      }

      // close enough to cut, or to shove with the shield
      if (adx < 17 * s && above > -10 && above < 30 * s && now > me.attackReady) {
        if (can('bash') && now > me.bashReady && Math.random() < 0.24 + 0.22 * B.iq) startBash(now);
        else startCombo(now);
        return;
      }
      // the soldier right above him: a rising cut
      if (can('rise') && above > 40 && above < 230 && adx < 95 && now > me.riseReady && roll(1.8 + B.antiAir)) { startRise(now); return; }
      // Shadow-Blink flank (works across elevations to immediately close gaps!)
      if (can('blink') && (adx > 130 || Math.abs(above) > 120) && adx < 680 && Math.abs(above) < 620 && now > me.blinkReady && roll((0.45 + 0.9 * B.blink) * (me.phase >= 2 || Math.abs(above) > 140 ? 1.35 : 0.85))) {
        const target = lineFor(pl.x, pl.y);
        if (target) {
          startBlink(now, predict(B.lead * 0.4) - pl.dir * 22 * s, target);
          return;
        }
      }
      // If the soldier is far away vertically, prioritize chasing instead of spamming ground attacks
      const farVert = Math.abs(above) > 170;
      // Void Lance piercing dash across the platform
      if (!farVert && level && can('lance') && adx > 140 && adx < 540 && now > me.lanceReady && roll((0.55 + 0.65 * B.iq) * B.rush)) {
        startLance(now);
        return;
      }
      if (!farVert && level && adx > 26 * s && adx < 400 && now > me.lungeReady && roll((me.phase === 1 ? 1.3 : 0.85) * B.rush)) {
        windup('lunge-windup', 300 * rage(), now);
        me.target = predict(B.lead) - me.dir * 4 * s;
        me.lungeReady = now + 2300 * rage();
        return;
      }
      // Diagonal X-Wave to catch jumpers and mid-range strafers
      if (!farVert && can('cross') && (me.phase >= 2 || B.level >= 7) && adx > 120 && adx < 560 && now > me.crossReady && roll((0.6 + 0.5 * B.iq) * B.ranged)) {
        startCross(now);
        return;
      }
      // daggers for a soldier who keeps his distance or camps on another line
      if (Math.abs(above) < 320 && (me.phase === 3 || (me.phase === 2 && B.level >= 3) || B.level >= 8) && adx > 130 && now > me.daggerReady && roll((level ? 0.5 : 0.95) * B.ranged)) {
        windup('dagger-windup', 350 * rage(), now);
        me.daggerReady = now + 2800 * rage();
        return;
      }
      // Meteor Apex Slam (Phase 2+ or clever knight, within reachable height)
      if (can('meteor') && me.phase >= 2 && adx < 500 && above > -120 && above < 320 && now > me.meteorReady && roll(me.phase === 3 ? 0.85 : 0.55)) {
        const target = lineFor(pl.x, pl.y);
        if (target) {
          startMeteor(now, target);
          return;
        }
      }
      if (me.phase >= 2 && adx < 460 && above > -40 && above < 320 && now > me.slamReady && roll(me.phase === 3 ? 0.9 : 0.6)) {
        const target = lineFor(pl.x, pl.y);
        if (target && pl.y <= me.y + 4) {
          me.act = 'slam';
          me.slamReady = now + 3400 * rage();
          jumpTo(target, clamp(predict(B.lead + 0.15), target.x0 + 20, target.x1 - 20), 140);
          me.state = 'windup';
          return;
        }
      }
      if (me.phase >= 2 && level && adx > 150 && now > me.waveReady && roll(me.phase === 3 ? 1.4 : 1)) {
        windup('wave-windup', 390 * rage(), now);
        me.waveReady = now + 2500 * rage();
        return;
      }
      if (me.phase === 3 && level && adx < 320 && now > me.spinReady && roll(1.2)) {
        windup('spin-windup', 420, now);
        me.spinReady = now + 4200;
        return;
      }
      if (!farVert && can('rain') && me.phase === 3 && now > me.rainReady && roll(0.55)) {
        windup('rain-windup', 600, now);
        me.state = 'victory';
        return;
      }

      // moving: to the soldier's line (across gaps too), or along his own toward him
      const target = lineFor(pl.x, pl.y);
      if (target && (target.el !== p.el || target.edge !== p.edge)) moveToward(target, predict(B.lead * 0.5), speed * 1.45, dt, now);
      else if (!(adx > 12 * s && walk(clamp(pl.x - me.dir * 10 * s, p.x0 + 8, p.x1 - 8), speed, dt))) me.state = 'stand';
      // a clever knight rolls in to close a long gap
      if (!me.act && can('roll') && level && adx > 240 && now > me.rollReady && roll(0.6 * B.iq)) startRoll(me.dir, now);
    };

    // back into view from the top of the screen, a little way from the soldier
    const dropIn = (now) => {
      const target = lineFor(pl.x, pl.y);
      const room = pl.x - window.scrollX > vw / 2 ? -1 : 1;
      const rawX = pl.x + room * Math.min(280, vw * 0.36);
      me.on = null;
      me.act = null;
      me.meteorDiving = false;
      me.meteorHangUntil = 0;
      me.blinkTo = null;
      me.blinkFrom = null;
      me.ignore = null;
      me.ignoreUntil = 0;
      me.farSince = 0;
      me.x = target ? clamp(rawX, target.x0 + 20, target.x1 - 20) : clamp(rawX, 20, root.clientWidth - 20);
      me.y = Math.min(window.scrollY + headerBottom() + 10, (target ? target.y : pl.y) - 180);
      me.dropTargetY = target ? target.y : pl.y;
      me.vx = 0;
      me.vy = 160;
      me.state = 'fall';
      me.bangUntil = now + 1000;
      offscreenFor = 0;
    };

    const setScroll = (y) => {
      const max = root.scrollHeight - vh;
      const next = clamp(Math.round(y), 0, max);
      // Lenis is stopped during a fight and its limit goes stale as damaged parts sink,
      // so the camera moves the window itself.
      window.scrollTo({ top: next, behavior: 'instant' });
    };

    const onPhase = (next, now) => {
      const on = next === 'intro' || next === 'fighting';
      root.classList.toggle('is-fighting', on);
      gun.firing = false;
      if (on) window.lenis?.stop?.();
      else window.lenis?.start?.();
      if (next === 'intro') {
        baseMemory = fight.get().memory || loadMemory();
        brain = think(baseMemory);
        fight.set({ knightLevel: brain.level, lesson: brain.lesson, nextSkill: brain.next });
        track = { seconds: 0, weapons: {}, rangeSum: 0, rangeN: 0, jumps: 0, dashes: 0, parries: 0, reloads: 0, airFrames: 0, totalFrames: 0, hitsTaken: 0, done: false };
        daggers.length = 0;
        swords.length = 0;
        blackholes.length = 0;
        bhFlashes.length = 0;
        me.eaten = null;
        releaseAll();
        discs.length = 0;
        arrows.length = 0;
        flames.length = 0;
        grenades.length = 0;
        bolts.length = 0;
        reflected.length = 0;
        me.trail = [];
        me.bashReady = now + 1500;
        me.riseReady = now + 1000;
        me.daggerReady = now + 2200;
        me.rainReady = now + 3000;
        me.rollReady = now + 900;
        me.blinkReady = now + 1800;
        me.lanceReady = now + 2400;
        me.counterReady = now + 1600;
        me.crossReady = now + 2200;
        me.meteorReady = now + 3000;
        me.blinkTo = null;
        me.blinkFrom = null;
        me.meteorHangUntil = 0;
        me.meteorDiving = false;
        me.dropTargetY = 0;
        me.farSince = 0;
        me.lastAdaptAt = now;
        me.progressAt = now + 1500;
        me.anchor = null;
        me.unsticks = [];
        tracers.length = 0;
        waves.length = 0;
        quakes.length = 0;
        rockets.length = 0;
        blasts.length = 0;
        gun.swingUntil = 0;
        gun.reloadUntil = 0;
        gun.chargeStart = 0;
        gun.shockHits = 0;
        gun.bloom = weapon().bloom?.[0] || 0;
        me.dead = false;
        me.act = null;
        me.phase = 1;
        me.flinch = 0;
        me.burnUntil = 0;
        me.burnTick = 0;
        me.hitTimes = [];
        me.invulnUntil = 0;
        me.attackReady = now + 800;
        me.lungeReady = now + 1800;
        me.slamReady = now + 1500;
        me.waveReady = now + 1500;
        me.spinReady = now + 1500;
        me.guardReady = 0;
        introTime = 0;
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        platforms = readPlatforms();
        spawnPlayer();
        dropIn(now);
        me.bangUntil = now + 1600;
        playSfx('fightStart');
      } else if (next === 'lost') {
        stopAllLoops();
        playSfx('fightLose');
        remember('lost');
        me.act = null;
        me.blinkTo = null;
        me.blinkFrom = null;
        gun.chargeStart = 0;
        if (me.on) me.state = 'victory';
        daggers.length = 0;
        swords.length = 0;
        blackholes.length = 0;
        bhFlashes.length = 0;
        me.eaten = null;
        releaseAll(true, now);
        discs.length = 0;
        arrows.length = 0;
        flames.length = 0;
        grenades.length = 0;
        reflected.length = 0;
      } else if (next === 'won') {
        stopAllLoops();
        playSfx('fightWin');
        remember('won');
        me.blinkTo = null;
        me.blinkFrom = null;
        gun.chargeStart = 0;
        daggers.length = 0;
        swords.length = 0;
        blackholes.length = 0;
        bhFlashes.length = 0;
        me.eaten = null;
        releaseAll(true, now);
        discs.length = 0;
        arrows.length = 0;
        flames.length = 0;
        grenades.length = 0;
        reflected.length = 0;
      } else if (next === 'idle') {
        stopAllLoops();
        remember('left');
        me.dead = false;
        me.act = null;
        me.blinkTo = null;
        me.blinkFrom = null;
        gun.chargeStart = 0;
        me.state = 'stand';
        pl.active = false;
        waves.length = 0;
        quakes.length = 0;
        daggers.length = 0;
        swords.length = 0;
        blackholes.length = 0;
        bhFlashes.length = 0;
        me.eaten = null;
        releaseAll(true, now);
        discs.length = 0;
        arrows.length = 0;
        flames.length = 0;
        grenades.length = 0;
        bolts.length = 0;
        reflected.length = 0;
      }
    };

    // ── knight physics ─────────────────────────────────────────
    const fly = (dt, now) => {
      const prevY = me.y;
      if (me.act === 'meteor') {
        if (!me.meteorDiving && !me.meteorHangUntil) {
          // steer smoothly toward the soldier during the meteor ascent
          me.vx += (clamp((pl.x - me.x) * 2.4, -720, 720) - me.vx) * Math.min(1, dt * 5);
          if (me.vy >= -40) {
            me.meteorHangUntil = now + 200;
            me.vx = 0;
            me.vy = 0;
            me.state = 'windup';
            return;
          }
        }
        if (me.meteorHangUntil && now < me.meteorHangUntil) {
          me.vx = 0;
          me.vy = 0;
          me.state = 'windup';
          return;
        }
        if (me.meteorHangUntil && now >= me.meteorHangUntil && !me.meteorDiving) {
          me.meteorDiving = true;
          me.meteorHangUntil = 0;
          me.vx = clamp((pl.x - me.x) * 3.0, -520, 520);
          me.vy = 1650;
          me.dropTargetY = pl.y;
          me.state = 'thrust';
          burst(me.x, me.y - 16 * s, 10, 0.9);
        }
      }
      me.vy = Math.min(me.meteorDiving ? 1850 : FALL_MAX, me.vy + G * dt);
      me.x = clamp(me.x + me.vx * dt, 12, Math.max(12, root.clientWidth - 12));
      me.y += me.vy * dt;
      if (me.act === 'slam' || me.act === 'meteor') {
        me.state = me.vy < 0 ? 'windup' : 'thrust';
        if (me.meteorDiving) me.trail.push({ x: me.x, y: me.y, until: now + 110, dir: me.dir });
      } else if (me.act === 'rise') {
        me.state = me.vy < 0 ? 'slash' : 'fall';
        if (me.vy < 0) strike({ l: me.x - 12 * s, r: me.x + 12 * s, t: me.y - 46 * s, b: me.y - 12 * s }, 1, now);
      } else if (me.act === 'roar') me.state = 'victory';
      else if (me.vy > 0 && !me.dead) me.state = 'fall';
      if (me.vy <= 0) return;
      const p = land(me, prevY, now);
      if (!p) return;
      if (me.vy === 0 && prevY < p.y - 40) burst(me.x, p.y, 6, 0.5);
      me.vx = 0;
      idle = 0;
      if (me.dead) me.state = 'down';
      else if (me.act === 'meteor') {
        me.meteorDiving = false;
        me.meteorHangUntil = 0;
        strike({ l: me.x - 18 * s, r: me.x + 18 * s, t: me.y - 26 * s, b: me.y + 4 }, 2, now);
        quake(me.x, p, [-1, 1], now, true);
        playSfx('meteorImpact', { pan: panAt(me.x) });
        // twin shrapnel daggers arc upward from the crater
        for (const sx of [-1, 1]) {
          daggers.push({ x: me.x + sx * 8 * s, y: me.y - 12 * s, vx: sx * 340, vy: -520, until: now + 1600 });
        }
        shake = Math.max(shake, 0.38);
        burst(me.x, me.y, 22, 1.3);
        damageAt(me.x, me.y, 'crack', 1, 0, 1.4);
        me.act = 'recover';
        me.actUntil = now + 520 * rage();
        me.state = 'stand';
      } else if (me.act === 'slam') {
        strike({ l: me.x - 14 * s, r: me.x + 14 * s, t: me.y - 24 * s, b: me.y + 2 }, 2, now);
        quake(me.x, p, [-1, 1], now);
        damageAt(me.x, me.y, 'crack', 1);
        me.act = 'recover';
        me.actUntil = now + 480;
        me.state = 'stand';
      } else if (me.act === 'rise') {
        me.act = 'recover';
        me.actUntil = now + 350 * rage();
        me.state = 'stand';
      } else if (me.act === 'roar') me.state = 'victory';
      else {
        me.act = null;
        me.blinkTo = null;
        me.blinkFrom = null;
        me.state = phase === 'lost' ? 'victory' : 'stand';
      }
    };

    // what the knight makes of you, from his memory + live telemetry
    const think = (memory) => {
      const level = levelOf(memory);
      const iq = level / MAX_LEVEL;
      const fav = favouriteWeapon(memory);
      const b = {
        level,
        iq,
        lead: 0.12 + 0.36 * iq,
        react: 1.08 + 0.85 * iq,
        dodge: 0.22 + 0.65 * iq,
        feint: 0.04 * level,
        antiAir: 0.2 * iq,
        rush: 1 + 0.25 * iq,
        ranged: 1 + 0.25 * iq,
        counter: 0.18 + 0.52 * iq,
        blink: 0.22 + 0.58 * iq,
        lesson: level ? 'general' : 'first',
        skills: skillsAt(level),
        next: nextSkill(level),
      };
      if (!level) return b;
      if ((memory.reloads || 0) > 2.2) { b.rush += 0.45; b.blink += 0.2; b.lesson = 'reload'; }
      if (memory.jumps > 20 || (memory.airRatio || 0) > 0.38) { b.antiAir = 1.2 + 1.8 * iq; b.lesson = 'jumps'; }
      if (memory.range > 410) { b.ranged = 1.6 + 1.1 * iq; b.blink += 0.18; b.lesson = 'range'; }
      if (['ak', 'uzi', 'deagle', 'minigun'].includes(fav)) { b.rush = 1.35 + 0.65 * iq; b.counter += 0.18; b.lesson = fav; }
      if (fav === 'shotgun' || fav === 'flamer') { b.ranged = 1.8 + iq; b.lesson = fav; }
      if (fav === 'crossbow' || fav === 'launcher') { b.dodge += 0.24; b.rush = 1.25 + 0.5 * iq; b.lesson = fav; }
      if (fav === 'sniper') { b.dodge += 0.22; b.rush = 1.3 + 0.55 * iq; b.blink += 0.16; b.lesson = fav; }
      if (fav === 'rpg') { b.dodge += 0.28; b.lesson = fav; }
      if (fav === 'blackhole') { b.blink += 0.3; b.dodge += 0.2; b.lesson = fav; }
      if (fav === 'railgun') { b.dodge += 0.25; b.blink += 0.25; b.rush += 0.35; b.lesson = fav; }
      if (fav === 'tesla') { b.ranged = 1.7 + iq; b.counter += 0.2; b.lesson = fav; }
      if (fav === 'disc') { b.dodge += 0.22; b.antiAir += 0.6; b.lesson = fav; }
      if (fav === 'katana' || memory.parries > 1.3) { b.feint = 0.24 + 0.5 * iq; b.lesson = 'parry'; }
      // he only talks about a lesson he has the move for
      const needs = { jumps: 'rise', parry: 'feint', reload: 'blink', sniper: 'roll', rpg: 'roll', disc: 'roll', blackhole: 'blink', railgun: 'blink', crossbow: 'roll', launcher: 'roll' };
      if (needs[b.lesson] && !b.skills.has(needs[b.lesson])) b.lesson = 'general';
      b.dodge = Math.min(0.92, b.dodge);
      b.counter = Math.min(0.85, b.counter);
      b.blink = Math.min(0.9, b.blink);
      return b;
    };
    const remember = (result) => {
      if (!track || track.done) return;
      track.done = true;
      const memory = learn(fight.get().memory || loadMemory(), track, result);
      fight.set({ memory });
    };

    // ── drawing ────────────────────────────────────────────────
    const drawFrame = (cells, x, y, dir, ghost = false) => {
      const bx = Math.round((x - window.scrollX) * dpr);
      const by = Math.round((y - window.scrollY) * dpr);
      for (const [cx, cy] of cells) {
        if (ghost && (cx + cy) % 2) continue;
        const ox = dir > 0 ? cx - AX : AX - cx - 1;
        ctx.fillRect(bx + ox * cell, by - (H - cy) * cell, cell, cell);
      }
    };

    // page coordinates
    const drawLine = (x0, y0, x1, y1, step, size) => {
      const sx = window.scrollX;
      const sy = window.scrollY;
      const d = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.floor(d / step));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        ctx.fillRect(Math.round((x0 + (x1 - x0) * t - sx) * dpr), Math.round((y0 + (y1 - y0) * t - sy) * dpr), size, size);
      }
    };

    const drawGun = (now) => {
      const w = weapon();
      const g = gunPoint(w.pivot[0], w.pivot[1], now);
      const sh = shoulder();
      drawLine(sh.x, sh.y, g.px, g.py, s, cell); // the arm
      const st = fight.get();
      const p = reloadProgress(now);
      const hideMag = w.kind === 'rocket' || w.kind === 'bolt'
        ? st.ammo <= 0 && (!st.reloading || p < 0.6)
        : ['blackhole', 'railgun', 'tesla', 'disc'].includes(w.kind)
          ? false
          : st.reloading && p > 0.12 && p < 0.72;
      const gp = gs();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(g.px - window.scrollX, g.py - window.scrollY);
      ctx.rotate(g.ang);
      ctx.scale(1, gun.flip);
      const sz = gp + 0.35;
      for (const [cx, cy, k] of w.cells) {
        if (k === 3 && hideMag) continue;
        ctx.fillRect((cx - w.pivot[0]) * gp, (cy - w.pivot[1]) * gp, sz, sz);
      }
      if (now < gun.flash && w.kind !== 'blade') {
        const mx = (w.muzzle[0] - w.pivot[0]) * gp;
        const my = (w.muzzle[1] - w.pivot[1]) * gp;
        const big = w.kick > 1.5 ? 2 : 0;
        const len = 3 + big + Math.floor(Math.random() * 3);
        for (let i = 0; i < len; i++) ctx.fillRect(mx + i * gp, my, sz, sz);
        for (let i = 1; i < 3 + big; i++) {
          ctx.fillRect(mx + i * gp, my - i * gp, sz, sz);
          ctx.fillRect(mx + i * gp, my + i * gp, sz, sz);
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // the sniper's laser, dotted out to where it points
      if (w.kind === 'pierce' && !st.reloading && now >= gun.next - 200) {
        const m = gunPoint(w.muzzle[0], w.muzzle[1], now);
        const a = aimPage();
        drawLine(m.x, m.y, a.x, a.y, 7, Math.max(1, Math.round(dpr)));
      }
      // railgun charge halo + crisp pixel charge bar above the soldier
      if (w.kind === 'railgun' && gun.chargeStart > 0 && !st.reloading) {
        const charge = clamp((now - gun.chargeStart) / w.chargeMs, 0, 1);
        const m = gunPoint(w.muzzle[0], w.muzzle[1], now);
        const a = aimPage();
        drawLine(m.x, m.y, a.x, a.y, charge >= 0.72 ? 5 : 10, Math.max(1, Math.round(dpr)));
        const r = (2 + charge * 4) * s;
        for (let i = 0; i < 6; i++) {
          const ang = now * 0.015 + (i / 6) * Math.PI * 2;
          ctx.fillRect(Math.round((m.x + Math.cos(ang) * r - window.scrollX) * dpr), Math.round((m.y + Math.sin(ang) * r - window.scrollY) * dpr), cell, cell);
        }
        const bw = 16 * s;
        const bx = pl.x - bw / 2;
        const by = pl.y - 38 * s;
        drawLine(bx, by, bx + bw * charge, by, s, cell);
      }
      // the katana's cut leaves an arc for a moment
      if (gun.arc && now < gun.arc.until) {
        const c = gun.arc;
        const n = 14;
        const rad = (c.big ? 27 : 23) * s;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          if (t > 1 - (c.until - now) / 130 + 0.35) break;
          const a = c.ang + c.flip * (c.from + (c.to - c.from) * t);
          for (const k of c.big ? [0, 1.6] : [0]) {
            const x = c.x + Math.cos(a) * (rad - k * s);
            const y = c.y + Math.sin(a) * (rad - k * s);
            ctx.fillRect(Math.round((x - window.scrollX) * dpr), Math.round((y - window.scrollY) * dpr), cell, cell);
          }
        }
      }
    };

    const drawRocket = (r) => {
      const ca = Math.cos(r.a);
      const sa = Math.sin(r.a);
      for (let i = -3; i <= 3; i++) {
        for (const k of [-0.5, 0.5]) {
          const x = r.x + ca * i * s - sa * k * s;
          const y = r.y + sa * i * s + ca * k * s;
          ctx.fillRect(Math.round((x - window.scrollX) * dpr), Math.round((y - window.scrollY) * dpr), cell, cell);
        }
      }
    };

    const drawBlast = (b, now) => {
      const t = (now - b.at) / 280;
      const rad = b.r * (0.35 + 0.65 * t);
      const n = 28;
      for (let i = 0; i < n; i++) {
        if ((i + Math.floor(t * 6)) % 3 === 0) continue;
        const a = (i / n) * Math.PI * 2;
        ctx.fillRect(Math.round((b.x + Math.cos(a) * rad - window.scrollX) * dpr), Math.round((b.y + Math.sin(a) * rad - window.scrollY) * dpr), cell, cell);
      }
    };

    const drawWave = (w) => {
      // a crescent of steel, open toward where it came from
      const d = Math.sign(w.vx);
      for (let i = -5; i <= 5; i++) {
        const bend = Math.round((25 - i * i) / 8);
        for (let k = 0; k < 2; k++) {
          const x = w.x + d * (bend - k) * s;
          const y = w.y + i * s;
          ctx.fillRect(Math.round((x - window.scrollX) * dpr), Math.round((y - window.scrollY) * dpr), cell, cell);
        }
      }
    };

    const drawQuake = (q, now) => {
      const h = 3 + ((now / 40) | 0) % 3;
      for (let i = 0; i < 4; i++) {
        const x = q.x - q.dir * i * 2 * s;
        for (let k = 0; k < h - i; k++) {
          ctx.fillRect(Math.round((x - window.scrollX) * dpr), Math.round((q.y - (k + 1) * s - window.scrollY) * dpr), cell, cell);
        }
      }
    };

    const drawBlackHole = (bh, now) => {
      const sx = window.scrollX;
      const sy = window.scrollY;
      if (!bh.open) {
        // traveling singularity seed
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            if (Math.abs(ox) + Math.abs(oy) <= 1) {
              ctx.fillRect(Math.round((bh.x + ox * s - sx) * dpr), Math.round((bh.y + oy * s - sy) * dpr), cell, cell);
            }
          }
        }
        return;
      }
      const life = clamp((bh.until - now) / bh.duration, 0, 1);
      const pulse = 1 + 0.14 * Math.sin(now * 0.025);
      const coreR = (5 + 3 * (1 - life)) * s * pulse;
      // solid pixel event horizon core
      for (let oy = -coreR; oy <= coreR; oy += s) {
        for (let ox = -coreR; ox <= coreR; ox += s) {
          if (ox * ox + oy * oy <= coreR * coreR) {
            ctx.fillRect(Math.round((bh.x + ox - sx) * dpr), Math.round((bh.y + oy - sy) * dpr), cell, cell);
          }
        }
      }
      // orbiting 1-bit accretion rings & inward spiraling particles
      const ringR = bh.radius * (0.28 + 0.58 * life);
      const dots = 22;
      for (let i = 0; i < dots; i++) {
        const a = (i / dots) * Math.PI * 2 + now * 0.0055;
        const rx = Math.cos(a) * ringR;
        const ry = Math.sin(a) * ringR * 0.62;
        if (i % 2 === 0) ctx.fillRect(Math.round((bh.x + rx - sx) * dpr), Math.round((bh.y + ry - sy) * dpr), cell, cell);
      }
      const outerR = bh.radius * (0.85 + 0.15 * Math.sin(now * 0.01));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - now * 0.0035;
        const pull = ((now * 0.002 + i * 0.23) % 1);
        const rr = outerR * (1 - pull * 0.72);
        ctx.fillRect(Math.round((bh.x + Math.cos(a) * rr - sx) * dpr), Math.round((bh.y + Math.sin(a) * rr - sy) * dpr), cell, cell);
      }
    };

    const drawDisc = (d, now) => {
      const sx = window.scrollX;
      const sy = window.scrollY;
      // afterimage trail
      for (let i = 0; i < d.trail.length; i++) {
        const pt = d.trail[i];
        if (i % 2 === 0) ctx.fillRect(Math.round((pt.x - sx) * dpr), Math.round((pt.y - sy) * dpr), cell, cell);
      }
      // spinning 1-bit quantum saw ring
      const spin = now * 0.032;
      const rad = 4.2 * s;
      for (let i = 0; i < 8; i++) {
        const a = spin + (i / 8) * Math.PI * 2;
        ctx.fillRect(Math.round((d.x + Math.cos(a) * rad - sx) * dpr), Math.round((d.y + Math.sin(a) * rad - sy) * dpr), cell, cell);
        if (i % 2 === 0) {
          ctx.fillRect(Math.round((d.x + Math.cos(a) * (rad + 2 * s) - sx) * dpr), Math.round((d.y + Math.sin(a) * (rad + 2 * s) - sy) * dpr), cell, cell);
        }
      }
      ctx.fillRect(Math.round((d.x - sx) * dpr), Math.round((d.y - sy) * dpr), cell, cell);
    };

    const drawBolt = (bolt) => {
      const step = bolt.thick ? 2.5 : 4;
      const sz = bolt.thick ? Math.round(cell * 1.4) : cell;
      for (let i = 0; i < bolt.pts.length - 1; i++) {
        const a = bolt.pts[i];
        const b = bolt.pts[i + 1];
        drawLine(a.x, a.y, b.x, b.y, step, sz);
      }
    };

    // How an open black hole looks right now: it swells open with a flare, breathes,
    // then shrinks and overheats before it collapses.
    const holeLook = (bh, now) => {
      const full = bh.radius / 5.2;
      if (!bh.open) return { rs: 3.4, glow: 1.1, halo: 0.4, pull: 0 };
      const t = now - bh.openedAt;
      const u = clamp(t / 650, 0, 1);
      const grow = 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2; // ease out, with a little overshoot
      const end = 1 - clamp((bh.until - now) / 650, 0, 1);
      return {
        // it gets bigger the more of the page it has eaten
        rs: full * grow * (1 + 0.75 * bh.fed) * (1 - end * end * 0.92) * (1 + 0.025 * Math.sin(now * 0.008)),
        glow: 1 + 0.9 * Math.max(0, 1 - t / 500) + 0.35 * bh.fed + 1.3 * end,
        halo: Math.min(1, t / 400) * (1 - end * 0.5),
        pull: Math.min(1, t / 700) * (1 + 0.3 * end),
      };
    };
    const drawBlackHolesFx = (now) => {
      if (!bhFx && !bhFxFailed && (blackholes.length || bhFlashes.length || pulling(now))) {
        try {
          bhFx = createBlackHoleFx();
        } catch {
          bhFx = null;
        }
        if (!bhFx) bhFxFailed = true;
      }
      if (!bhFx) return false;
      const sx = window.scrollX;
      const sy = window.scrollY;
      const list = blackholes.map((bh) => {
        const look = holeLook(bh, now);
        return { x: bh.x - sx, y: bh.y - sy, rs: look.rs, glow: look.glow, halo: look.halo, roll: bh.roll, tilt: bh.tilt, spin: bh.spin, flash: 0 };
      });
      for (const f of bhFlashes) {
        const k = clamp((now - f.at) / 700, 0, 1);
        list.push({ x: f.x - sx, y: f.y - sy, rs: f.rs, glow: 0, halo: 0.6 * (1 - k), roll: f.roll, tilt: f.tilt, spin: f.spin, flash: Math.max(0.001, k) });
      }
      const sky = spaceState(now);
      const space = bhFx.hasSpace();
      document.documentElement.classList.toggle('bh-space-on', space && sky.on);
      sky.holes = sky.holes.map((o) => {
        const bh = blackholes.find((b) => b.id === o.id);
        const f = bhFlashes.find((fl) => fl.x - sx === o.x && fl.y - sy === o.y);
        return {
          ...o,
          rs: bh ? holeLook(bh, now).rs : 0,
          light: bh ? 0.6 + bh.fed : 0,
          flash: f ? Math.max(0, 1 - (now - f.at) / 600) ** 2 : 0,
          out: sky.back,
        };
      });
      if (!bhFx.render(list, (now % 600000) / 1000, sky)) {
        bhFx.destroy();
        bhFx = null;
        bhFxFailed = true;
        return false;
      }
      return true;
    };

    // The knight falling into the hole: torn from his line, he spirals in,
    // stretched along the fall and squeezed across it, and goes dark at the edge.
    const drawEaten = (now) => {
      const e = me.eaten;
      const u = clamp((now - e.at) / e.fall, 0, 1);
      if (u >= 1) return;
      const k = u * u * (0.3 + 0.7 * u);
      const r0 = Math.hypot(e.x0 - e.x, e.y0 - e.y) || 1;
      const a0 = Math.atan2(e.y0 - e.y, e.x0 - e.x);
      const turn = e.spin * (0.9 * u + 1.9 * k * k);
      const a = a0 + turn;
      const r = r0 * (1 - k);
      const bh = blackholes.find((b) => b.id === e.id);
      const rs = bh ? holeLook(bh, now).rs : 30;
      if (r < rs * 1.25) return; // past the horizon
      const tide = Math.min(1, (rs * 5) / Math.max(r, 1));
      const along = 1 + 1.6 * k * k + 1.4 * tide * tide;
      const across = Math.max(0.05, 1 - 0.85 * k - 0.3 * tide);
      const shrink = Math.max(0.05, 1 - 0.9 * k);
      const sx = window.scrollX;
      const sy = window.scrollY;
      ctx.save();
      ctx.translate((e.x + Math.cos(a) * r - sx) * dpr, (e.y + Math.sin(a) * r - sy) * dpr);
      ctx.rotate(a);
      ctx.scale(along * shrink, across * shrink);
      ctx.rotate(turn * 0.8 + e.tumble * k * 3 - a);
      ctx.translate(-(e.x0 - sx) * dpr, -(e.y0 - sy) * dpr);
      drawFrame(FRAMES.fall || FRAMES.stand, me.x, me.y, me.dir, r < rs * 3);
      ctx.restore();
    };

    // A window-sized blended canvas is composited with the whole page on every frame. That is
    // the price of a fight; strolling, he gets a canvas just bigger than himself.
    const fitSurface = () => {
      const small = phase === 'idle' && fight.get().phase === 'idle' && !me.eaten && !pl.active && !pageGone()
        && !blackholes.length && !blasts.length && !tracers.length && !shells.length && !grenades.length && !flames.length
        && !rockets.length && !arrows.length && !discs.length && !bolts.length && !daggers.length && !swords.length
        && !waves.length && !quakes.length && !reflected.length && performance.now() + clockOffset > hitMark.until;
      if (!small) {
        if (boxed) {
          boxed = null;
          canvas.style.cssText = '';
          canvas.width = Math.round(vw * dpr);
          canvas.height = Math.round(vh * dpr);
        }
        return;
      }
      if (!boxed) {
        boxed = { x: 0, y: 0, shown: true };
        canvas.width = Math.round(BOX * dpr);
        canvas.height = Math.round(BOX * dpr);
        canvas.style.cssText = `inline-size:${BOX}px;block-size:${BOX}px;inset:0 auto auto 0;position:absolute`;
      }
      // it lies on the page (never past its edges, which would stretch it), so it scrolls with
      // his ledge by itself even while a phone scrolls ahead of the script
      const px = clamp(Math.round(me.x - BOX / 2), 0, Math.max(0, root.clientWidth - BOX));
      const py = clamp(Math.round(me.y - BOX * 0.7), 0, root.scrollHeight - BOX);
      boxed.x = px - window.scrollX;
      boxed.y = py - window.scrollY;
      const shown = me.placed && boxed.y < vh * 1.5 && boxed.y > -BOX - vh * 0.5;
      if (shown !== boxed.shown) canvas.style.display = shown ? '' : 'none';
      boxed.shown = shown;
      if (shown) canvas.style.transform = `translate3d(${px}px, ${py}px, 0)`;
    };

    const draw = (now) => {
      fitSurface();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (boxed) {
        if (!boxed.shown) return;
        ctx.translate(-Math.round(boxed.x * dpr), -Math.round(boxed.y * dpr));
      }
      ctx.fillStyle = '#fff';
      const sy = window.scrollY;
      const quiver = shake > 0 ? Math.round((Math.random() - 0.5) * 6 * shake * 10) / 10 : 0;
      if (quiver) ctx.translate(quiver * dpr, 0);

      // once the page is gone, its lines still hold you up: show them, faintly
      if (pageGone()) {
        const dot = Math.max(1, Math.round(dpr));
        for (const p of platforms) {
          if (p.y - sy < -10 || p.y - sy > vh + 10) continue;
          drawLine(p.x0, heightAt(p, p.x0), p.x1, heightAt(p, p.x1), 7, dot);
        }
      }

      const ky = me.y - sy;
      if (me.eaten) drawEaten(now);
      else if (me.placed && ky > -120 && ky < vh + 120) {
        const frame = me.state === 'run' ? FRAMES.run[me.step % 4] : FRAMES[me.state] || FRAMES.stand;
        const shove = now < me.flinch ? -me.dir * s * 1.5 : 0;
        const roarShake = me.act === 'roar' ? (Math.random() - 0.5) * 2 * s : 0;
        const blink = now < me.invulnUntil && Math.floor(now / 90) % 2 === 0;
        for (const t of me.trail) drawFrame(FRAMES.sit, t.x, t.y, t.dir, true);
        drawFrame(frame, me.x + shove + roarShake, me.y, me.dir, blink);
        if (now < me.bangUntil && me.on && !me.dead) drawFrame(BANG, me.x, me.y, 1);
        // a glint on the raised blade just before a cut or a throw lands
        const winding = me.act && me.act.endsWith('windup');
        if (winding && (me.actUntil - now < 170 || (me.feint && Math.abs(now - me.feint) < 110))) {
          const gx = me.x - me.dir * 11 * s;
          const gy = me.y - 29 * s;
          drawLine(gx - 3 * s, gy, gx + 3 * s, gy, s, cell);
          drawLine(gx, gy - 3 * s, gx, gy + 3 * s, s, cell);
        }
        // Shadow-Blink destination telegraph
        if (me.act === 'blink-windup' && me.blinkTo) {
          drawLine(me.x, me.y - 14 * s, me.blinkTo.x, me.blinkTo.y - 14 * s, 14, Math.max(1, Math.round(dpr)));
          const tx = me.blinkTo.x;
          const ty = me.blinkTo.y - 14 * s;
          drawLine(tx - 5 * s, ty - 5 * s, tx + 5 * s, ty + 5 * s, s, cell);
          drawLine(tx - 5 * s, ty + 5 * s, tx + 5 * s, ty - 5 * s, s, cell);
        }
        // Void Lance horizontal telegraph across the platform
        if (me.act === 'lance-windup') {
          drawLine(me.x, me.y - 14 * s, me.target, me.y - 14 * s, 9, Math.max(1, Math.round(dpr * 1.5)));
        }
        // Radiant Counter-Stance rotating diamond aura
        if (me.act === 'counter') {
          const r = 17 * s;
          const cy = me.y - 15 * s;
          const spin = (Math.floor(now / 70) % 2) * 0.25;
          for (let i = 0; i < 4; i++) {
            const a0 = spin + (i / 4) * Math.PI * 2;
            const a1 = spin + ((i + 1) / 4) * Math.PI * 2;
            drawLine(me.x + Math.cos(a0) * r, cy + Math.sin(a0) * r, me.x + Math.cos(a1) * r, cy + Math.sin(a1) * r, 4, cell);
          }
        }
        // Meteor Apex hang glint
        if (me.act === 'meteor' && me.meteorHangUntil > now) {
          const gx = me.x;
          const gy = me.y - 22 * s;
          drawLine(gx - 8 * s, gy, gx + 8 * s, gy, s, cell);
          drawLine(gx, gy - 8 * s, gx, gy + 8 * s, s, cell);
        }
      }

      if (pl.active) {
        for (const t of pl.trail) drawFrame(PLAYER_FRAMES.dash, t.x, t.y, pl.dashDir, true);
        const blink = !pl.dead && now < pl.invulnUntil && Math.floor(now / 80) % 2 === 0;
        if (!blink) {
          const frame = pl.state === 'run' ? PLAYER_FRAMES.run[pl.step % 4] : PLAYER_FRAMES[pl.state] || PLAYER_FRAMES.stand;
          drawFrame(frame, pl.x, pl.y, pl.dead ? 1 : pl.dir);
          if (!pl.dead) drawGun(now);
        }
      }

      for (const w of waves) drawWave(w);
      for (const r of rockets) drawRocket(r);
      for (const b of arrows) {
        const a = Math.atan2(b.vy, b.vx);
        drawLine(b.x - Math.cos(a) * 9 * s, b.y - Math.sin(a) * 9 * s, b.x, b.y, s, cell);
        drawLine(b.x - Math.cos(a) * 9 * s - Math.sin(a) * 1.5 * s, b.y - Math.sin(a) * 9 * s + Math.cos(a) * 1.5 * s,
          b.x - Math.cos(a) * 7 * s, b.y - Math.sin(a) * 7 * s, s, cell);
      }
      for (const f of flames) {
        // a ragged ball of fire that grows and thins out as it burns away
        const t = 1 - f.life / f.max;
        const r = (2 + t * 7) * s;
        const n = Math.round(10 - t * 6);
        for (let k = 0; k < n; k++) {
          const a = Math.random() * Math.PI * 2;
          const d = Math.random() * r;
          ctx.fillRect(Math.round((f.x + Math.cos(a) * d - window.scrollX) * dpr), Math.round((f.y + Math.sin(a) * d - window.scrollY) * dpr), cell, cell);
        }
      }
      for (const g of grenades) {
        const blink = (g.at - now) < 350 && Math.floor(now / 60) % 2;
        for (const [ox, oy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, -2]]) {
          if (blink && ox === 0 && oy === 0) continue;
          ctx.fillRect(Math.round((g.x + ox * s - window.scrollX) * dpr), Math.round((g.y + oy * s - window.scrollY) * dpr), cell, cell);
        }
      }
      if (!drawBlackHolesFx(now)) for (const bh of blackholes) drawBlackHole(bh, now);
      for (const d of discs) drawDisc(d, now);
      for (const bolt of bolts) drawBolt(bolt);
      for (const rb of reflected) {
        for (const [ox, oy] of [[0, -2], [2, 0], [0, 2], [-2, 0], [0, 0]]) {
          ctx.fillRect(Math.round((rb.x + ox * s - window.scrollX) * dpr), Math.round((rb.y + oy * s - sy) * dpr), cell, cell);
        }
      }
      for (const d of daggers) {
        const a = Math.atan2(d.vy, d.vx);
        drawLine(d.x - Math.cos(a) * 5 * s, d.y - Math.sin(a) * 5 * s, d.x, d.y, s, cell);
        drawLine(d.x - Math.cos(a) * 4 * s - Math.sin(a) * 1.5 * s, d.y - Math.sin(a) * 4 * s + Math.cos(a) * 1.5 * s,
          d.x - Math.cos(a) * 4 * s + Math.sin(a) * 1.5 * s, d.y - Math.sin(a) * 4 * s - Math.cos(a) * 1.5 * s, s, cell);
      }
      for (const w of swords) {
        if (now < w.fallAt) {
          // a warning on the line: where a sword is about to land
          if (Math.floor(now / 90) % 2) drawLine(w.x - 3 * s, w.ground - s, w.x + 3 * s, w.ground - s, s, cell);
          continue;
        }
        drawLine(w.x, w.y - 16 * s, w.x, w.y, s, cell); // blade
        drawLine(w.x - 3 * s, w.y - 13 * s, w.x + 3 * s, w.y - 13 * s, s, cell); // guard
        drawLine(w.x, w.y - 19 * s, w.x, w.y - 16 * s, s, cell); // grip
      }
      for (const b of blasts) drawBlast(b, now);
      if (now - gun.parryAt < 160) {
        const r = (now - gun.parryAt) / 160;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          drawLine(gun.parryX + Math.cos(a) * 4 * s, gun.parryY + Math.sin(a) * 4 * s, gun.parryX + Math.cos(a) * (6 + r * 8) * s, gun.parryY + Math.sin(a) * (6 + r * 8) * s, s, cell);
        }
      }
      for (const q of quakes) drawQuake(q, now);
      for (const t of tracers) drawLine(t.x0, t.y0, t.x1, t.y1, t.thick ? 3 : 9, cell);
      for (const b of bits) ctx.fillRect(Math.round((b.x - window.scrollX) * dpr), Math.round((b.y - sy) * dpr), cell, cell);
      const u = Math.max(1, Math.round(s * 0.7 * dpr));
      for (const sh of shells) ctx.fillRect(Math.round((sh.x - window.scrollX) * dpr), Math.round((sh.y - sy) * dpr), u * (sh.big ? 3 : 2), u * (sh.big ? 2 : 1));

      if (now < hitMark.until && pointer) {
        const r = hitMark.big ? 9 : 6;
        const px = pointer.cx + window.scrollX;
        const py = pointer.cy + window.scrollY;
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          drawLine(px + dx * r, py + dy * r, px + dx * (r + 6), py + dy * (r + 6), 2, Math.max(2, Math.round(dpr * 2)));
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };

    // ── loop ───────────────────────────────────────────────────
    // the HUD steps aside: it fades and lets clicks through while a fighter is behind it
    let hudAt = 0;
    const hudDodge = (now) => {
      if (now < hudAt) return;
      hudAt = now + 120;
      const hud = document.querySelector('.fight-hud');
      if (!hud) return;
      let behind = false;
      if (phase !== 'idle') {
        const r = hud.getBoundingClientRect();
        const sx = window.scrollX;
        const sy = window.scrollY;
        const pad = 28;
        const under = (b) => b.r - sx > r.left - pad && b.l - sx < r.right + pad && b.b - sy > r.top - pad && b.t - sy < r.bottom + pad;
        behind = (pl.active && under(playerBox())) || (!me.dead && under(knightBox()));
      }
      if (behind !== hud.classList.contains('is-behind')) hud.classList.toggle('is-behind', behind);
    };

    const update = (now, dt) => {
      frameCount++;
      if (frameCount % (fightingNow() ? 4 : 30) === 0 && !pulling(now) && !(touch && scrollSpeed > 25)) platforms = readPlatforms();
      hudDodge(now);
      // a safety net: a knight with a broken position or health is put right, never left invisible
      if (fightingNow()) {
        const hp = fight.get().knightHp;
        if (!Number.isFinite(hp)) fight.set({ knightHp: Number.isFinite(me.safeHp) ? me.safeHp : KNIGHT_MAX });
        else me.safeHp = hp;
        if (!me.dead && (![me.x, me.y, me.vx, me.vy].every(Number.isFinite))) {
          me.vx = 0;
          me.vy = 0;
          if (!Number.isFinite(me.x)) me.x = pl.x;
          if (!Number.isFinite(me.y)) me.y = pl.y;
          dropIn(now);
        }
      }

      // Smoothed signed scroll velocity: clamp single-frame anchor jumps so `still` recovers promptly.
      const y = window.scrollY;
      const rawVel = clamp((y - lastScroll) / Math.max(dt, 0.001), -3600, 3600);
      scrollVel += (rawVel - scrollVel) * Math.min(1, dt * 8);
      scrollSpeed = Math.abs(scrollVel);
      if (scrollSpeed > 25) {
        scrollDir = scrollVel > 0 ? 1 : -1;
        still = 0;
        rest = null; // reset here, not in calm(): he may be in the air while the page moves
      } else {
        still += dt;
      }
      lastScroll = y;

      const next = fight.get().phase;
      if (next !== phase) {
        phase = next;
        onPhase(next, now);
      }
      const fighting = fightingNow();

      stepPlayer(dt, now);

      if (!me.placed) place();
      if (me.placed) {
        if (me.eaten) {
          me.state = 'fall';
        } else if (me.on) {
          if (follow(me)) {
            me.x = clamp(me.x, me.on.x0 + 8, me.on.x1 - 8);
            if (phase === 'idle') calm(dt, now);
            else if (phase === 'intro') {
              introTime += dt;
              me.state = 'stand';
              me.dir = pl.x >= me.x ? 1 : -1;
              if (introTime > 1.2) fight.set({ phase: 'fighting' });
            } else if (phase === 'fighting') {
              stepAct(now, dt);
              if (!me.act && me.on) hunt(dt, now);
            } else if (phase === 'won') me.state = 'down';
            else if (phase === 'lost') me.state = 'victory';
            // whatever moved him along the line, his feet stay on it, slope and all
            if (me.on) me.y = heightAt(me.on, me.x);
          }
        } else {
          fly(dt, now);
        }
        if (me.state === 'run') {
          me.stepTime += dt;
          if (me.stepTime > 0.085) { me.stepTime = 0; me.step++; }
        }

        // In calm mode, if a long scroll leaves him off-screen, drop smoothly from above the top edge.
        if (phase === 'idle') {
          const sy = window.scrollY;
          const farOffscreen = touch ? me.y < sy - (me.on ? 0 : 60) || me.y > sy + vh + 60 : me.y < sy - vh * 0.6 || me.y > sy + vh * 1.35;
          if (farOffscreen && still > 0.28) reenterFromTop();
        }
        // He never gets lost: off screen or stuck far away in a fight, he closes in or drops back in.
        if (fighting && !me.dead) {
          const ky = me.y - window.scrollY;
          offscreenFor = ky < -40 || ky > vh + 80 ? offscreenFor + dt : 0;
          if (offscreenFor > 1.0) dropIn(now);
          const distToPl = Math.hypot(pl.x - me.x, pl.y - me.y);
          const vertGap = Math.abs(pl.y - me.y);
          if (phase === 'fighting' && (distToPl > 280 || vertGap > 130)) {
            me.farSince += dt;
            if (me.farSince > 4.2) {
              dropIn(now);
            } else if (me.farSince > 2.4 && me.on && !me.act) {
              const target = lineFor(pl.x, pl.y);
              if (target) {
                me.farSince = 0;
                jumpTo(target, clamp(pl.x - Math.sign(pl.x - me.x || 1) * 40, target.x0 + 20, target.x1 - 20), 90);
              }
            }
          } else {
            me.farSince = 0;
          }
        }
        if (me.y > root.scrollHeight + 200) {
          if (fighting) dropIn(now);
          else reenterFromTop();
        }
      }

      if (fighting) {
        // the camera keeps the soldier between a third and two thirds down the screen
        const py = pl.y - window.scrollY;
        let want = null;
        if (py < vh * 0.38) want = pl.y - vh * 0.38;
        else if (py > vh * 0.7) want = pl.y - vh * 0.7;
        if (want !== null) setScroll(window.scrollY + (want - window.scrollY) * Math.min(1, dt * 9));

        const a = aimPage();
        const sh = shoulder();
        gun.ang = Math.atan2(a.y - sh.y, a.x - sh.x);
        gun.flip = Math.cos(gun.ang) < 0 ? -1 : 1;
        const w = weapon();
        if (controls.swap) { controls.swap = false; cycle(1, now); }
        if (controls.pick) { swap(controls.pick, now); controls.pick = null; }
        const firing = gun.firing || controls.fire;
        if (phase === 'fighting') {
          if (w.kind === 'railgun') {
            if (firing && !reloading() && fight.get().ammo > 0 && now >= gun.next) {
              if (!gun.chargeStart) gun.chargeStart = now;
              const c = clamp((now - gun.chargeStart) / w.chargeMs, 0, 1);
              updateChargeLoop(c, true);
              if (now - gun.chargeStart >= 1450) releaseRailgun(now); // auto-discharge on overcharge
            } else if (!firing && gun.chargeStart) {
              releaseRailgun(now);
            } else {
              stopChargeLoop();
            }
          } else {
            stopChargeLoop();
            if (!firing) gun.spinStart = 0;
            else if (!gun.spinStart) gun.spinStart = now;
            if (firing && now >= gun.next) {
              // the minigun's barrels spin up while the trigger is held
              const spun = w.spinUp ? clamp((now - gun.spinStart) / w.spinUp, 0, 1) : 1;
              gun.next = now + (w.spinUp ? w.slowRate + (w.rate - w.slowRate) * spun : w.rate);
              fire(now);
            }
          }
        } else {
          stopChargeLoop();
        }
        if (!firing && w.bloom) gun.bloom = Math.max(w.bloom[0], gun.bloom - dt * 0.12);
        if (reloading() && now >= gun.reloadUntil) {
          fight.set({ ammo: w.mag, reloading: false });
          playSfx('reloadDone', { scifi: isScifi(w.kind), pan: panAt(pl.x) });
        }
      }
      gun.recoil = Math.max(0, gun.recoil - dt * 14);
      shake = Math.max(0, shake - dt);

      // sword waves fly straight (or diagonally for X-Waves); shockwaves run along their line until it ends
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i];
        w.x += w.vx * dt;
        if (w.vy) w.y += w.vy * dt;
        if (phase === 'fighting') strike({ l: w.x - 4 * s, r: w.x + 4 * s, t: w.y - 6 * s, b: w.y + 6 * s }, 1, now, false);
        const wx = w.x - window.scrollX;
        const wy = w.y - window.scrollY;
        if (now > w.until || wx < -60 || wx > vw + 60 || wy < -80 || wy > vh + 80) {
          damageAt(w.x - Math.sign(w.vx) * 30, w.y, 'slash', Math.sign(w.vx), 0, 0.6);
          waves.splice(i, 1);
        }
      }
      for (let i = quakes.length - 1; i >= 0; i--) {
        const q = quakes[i];
        const step = q.speed * dt;
        q.x += q.dir * step;
        q.travelled += step;
        q.p = platforms.find((p) => p.el === q.p.el && p.edge === q.p.edge) || q.p;
        q.y = heightAt(q.p, q.x);
        if (q.travelled > 130) {
          q.travelled = 0;
          addMark('crack', q.x, q.y - 4, 0);
        }
        if (phase === 'fighting' && pl.on && pl.on.el === q.p.el && pl.on.edge === q.p.edge && Math.abs(pl.x - q.x) < 7 * s) hurtPlayer(1, q.x - q.dir * 20, now);
        if (q.x < q.p.x0 || q.x > q.p.x1 || now > q.until) quakes.splice(i, 1);
      }

      // reflected counter-bolts flying back at the soldier
      for (let i = reflected.length - 1; i >= 0; i--) {
        const rb = reflected[i];
        rb.x += rb.vx * dt;
        rb.y += rb.vy * dt;
        let gone = false;
        if (phase === 'fighting' && overlap({ l: rb.x - 4 * s, r: rb.x + 4 * s, t: rb.y - 4 * s, b: rb.y + 4 * s }, playerBox())) {
          gone = hurtPlayer(1, rb.x - rb.vx, now) || now < pl.invulnUntil;
        }
        const rx = rb.x - window.scrollX;
        const ry = rb.y - window.scrollY;
        if (!gone && (now > rb.until || rx < -60 || rx > vw + 60 || ry < -60 || ry > vh + 60)) gone = true;
        if (gone) reflected.splice(i, 1);
      }

      // Black Hole singularities: travel, open, pull knight & swallow projectiles, implode!
      for (let i = blackholes.length - 1; i >= 0; i--) {
        const bh = blackholes[i];
        if (!bh.open) {
          const step = Math.hypot(bh.vx, bh.vy) * dt;
          bh.x += bh.vx * dt;
          bh.y += bh.vy * dt;
          bh.travelLeft -= step;
          if (bh.travelLeft <= 0) {
            bh.x = bh.tx;
            bh.y = bh.ty;
            bh.open = true;
            bh.openedAt = now;
            bh.until = now + bh.duration;
            bh.nextTick = now + 180;
            shake = Math.max(shake, 0.32);
            burst(bh.x, bh.y, 14, 1.0);
            playSfx('blackholeOpen', { duration: bh.duration / 1000, pan: panAt(bh.x) });
            swallowBegin(bh.id, bh.x, bh.y, bh.spin, now);
          }
          continue;
        }
        cinemaUntil = Math.max(cinemaUntil, bh.until + 900);
        shake = Math.max(shake, 0.06 + 0.1 * bh.fed);
        // pull knight toward singularity center & deal periodic crush damage
        if (phase === 'fighting' && !me.dead && !me.eaten) {
          const kx = me.x;
          const ky = me.y - 14 * s;
          const dx = bh.x - kx;
          const dy = bh.y - ky;
          const dist = Math.hypot(dx, dy);
          if (dist < frontOf(bh.id, now) - 30) {
            // the front has reached him: torn off his line, he spirals in like the rest of the page
            me.eaten = { id: bh.id, x: bh.x, y: bh.y, x0: kx, y0: ky, at: now, fall: 1250 + Math.min(700, dist * 1.2), spin: bh.spin, tumble: Math.random() - 0.5, inside: false };
            me.act = null;
            me.vx = 0;
            me.vy = 0;
            me.state = 'fall';
            me.trail.length = 0;
          } else if (dist < bh.radius * 1.45) {
            const pull = (1 - dist / (bh.radius * 1.45)) * 560 * dt;
            if (me.on && me.act !== 'roll') {
              me.x = clamp(me.x + (dx / Math.max(dist, 12)) * pull, me.on.x0 + 8, me.on.x1 - 8);
            } else if (!me.on) {
              me.vx += (dx / Math.max(dist, 12)) * pull * 4;
              me.vy += (dy / Math.max(dist, 12)) * pull * 2.5;
            }
            if (now >= bh.nextTick && now >= me.invulnUntil && me.act !== 'roll') {
              bh.nextTick = now + 260;
              hurtKnight(bh.dmg, kx, ky, Math.sign(dx) || 1, now);
            }
          }
        }
        // the soldier feels it too, though less: he is further from his own shot's hole
        if (pl.active && !pl.dead) {
          const dx = bh.x - pl.x;
          const dy = bh.y - (pl.y - 14 * s);
          const dist = Math.hypot(dx, dy);
          if (dist < bh.radius * 1.3 && dist > 20) {
            const f = 1 - dist / (bh.radius * 1.3);
            pl.vx += (dx / dist) * 900 * f * dt;
            if (!pl.on) pl.vy += (dy / dist) * 700 * f * dt;
          }
        }
        // his falling swords are dragged in and eaten
        for (let j = swords.length - 1; j >= 0; j--) {
          const sw = swords[j];
          if (sw.fallAt > now || sw.stuck) continue;
          if (Math.hypot(sw.x - bh.x, sw.y - bh.y) < bh.radius * 0.8) {
            burst(sw.x, sw.y, 5, 0.6);
            swords.splice(j, 1);
          }
        }
        // your own rockets and grenades go off inside it
        for (let j = rockets.length - 1; j >= 0; j--) {
          if (Math.hypot(rockets[j].x - bh.x, rockets[j].y - bh.y) < bh.radius * 0.3) {
            explode(rockets[j].x, rockets[j].y, now);
            rockets.splice(j, 1);
          }
        }
        for (let j = grenades.length - 1; j >= 0; j--) {
          const g = grenades[j];
          const dx = bh.x - g.x;
          const dy = bh.y - g.y;
          const dist = Math.hypot(dx, dy);
          if (dist < bh.radius * 0.3) {
            explode(g.x, g.y, now, WEAPON.launcher);
            grenades.splice(j, 1);
          } else if (dist < bh.radius) {
            g.vx += (dx / dist) * 1400 * dt;
            g.vy += (dy / dist) * 1400 * dt;
          }
        }
        for (const sh of shells) {
          const dx = bh.x - sh.x;
          const dy = bh.y - sh.y;
          const dist = Math.hypot(dx, dy);
          if (dist < bh.radius * 1.2 && dist > 6) {
            sh.vx += (dx / dist) * 1100 * dt;
            sh.vy += (dy / dist) * 1100 * dt;
          }
        }
        // swallow enemy projectiles inside event horizon!
        for (let j = daggers.length - 1; j >= 0; j--) {
          if (Math.hypot(daggers[j].x - bh.x, daggers[j].y - bh.y) < bh.radius * 0.9) {
            burst(daggers[j].x, daggers[j].y, 3, 0.5);
            daggers.splice(j, 1);
          }
        }
        for (let j = waves.length - 1; j >= 0; j--) {
          if (Math.hypot(waves[j].x - bh.x, waves[j].y - bh.y) < bh.radius * 0.85) {
            burst(waves[j].x, waves[j].y, 6, 0.7);
            waves.splice(j, 1);
          }
        }
        for (let j = reflected.length - 1; j >= 0; j--) {
          if (Math.hypot(reflected[j].x - bh.x, reflected[j].y - bh.y) < bh.radius * 0.9) {
            reflected.splice(j, 1);
          }
        }
        // pull nearby sparks/shells into the vortex
        for (const b of bits) {
          const dx = bh.x - b.x;
          const dy = bh.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < bh.radius && dist > 6) {
            b.vx += (dx / dist) * 900 * dt;
            b.vy += (dy / dist) * 900 * dt;
          }
        }
        // final collapse explosion!
        if (now >= bh.until) {
          burst(bh.x, bh.y, 32, 1.5);
          blasts.push({ x: bh.x, y: bh.y, at: now, r: bh.radius * 0.9 });
          shake = Math.max(shake, 0.42);
          playSfx('blackholeCollapse', { pan: panAt(bh.x) });
          if (phase === 'fighting' && !me.dead && !me.eaten) {
            const d = Math.hypot(me.x - bh.x, me.y - 14 * s - bh.y);
            if (d < bh.radius * 1.05 && now >= me.invulnUntil) {
              hurtKnight(bh.collapseDmg, me.x, me.y - 14 * s, Math.sign(me.x - bh.x) || 1, now);
              stagger(now, 850);
            }
          }
          // what fell in stays in: the fight goes on in the space it left behind
          swallowEnd(bh.id, now);
          bhFlashes.push({ x: bh.x, y: bh.y, at: now, rs: holeLook(bh, now).rs, roll: bh.roll, tilt: bh.tilt, spin: bh.spin });
          if (me.eaten && me.eaten.id === bh.id) {
            // what is left of him crawls back out of the dark and drops in again
            me.eaten = null;
            if (phase === 'fighting' && !me.dead) {
              dropIn(now);
              stagger(now, 900);
            }
          }
          blackholes.splice(i, 1);
        }
      }

      // the page itself falls into open black holes
      const sizes = {};
      for (const bh of blackholes) if (bh.open) sizes[bh.id] = holeLook(bh, now).rs;
      const fedNow = swallowStep(now, (id) => sizes[id]);
      for (const bh of blackholes) if (bh.open && fedNow[bh.id] != null) bh.fed = Math.max(bh.fed, fedNow[bh.id]);
      // the knight, once he is in, is crushed
      if (me.eaten && !me.eaten.inside && now - me.eaten.at >= me.eaten.fall) {
        const e = me.eaten;
        e.inside = true;
        me.eaten = null;
        hurtKnight(Math.round(KNIGHT_MAX * 0.26), e.x, e.y, 1, now);
        if (!me.dead && phase === 'fighting') me.eaten = e;
        shake = Math.max(shake, 0.3);
      }
      for (let i = bhFlashes.length - 1; i >= 0; i--) if (now - bhFlashes[i].at > 700) bhFlashes.splice(i, 1);
      const cinema = (now < cinemaUntil && blackholes.some((bh) => bh.open)) || bhFlashes.length > 0;
      document.documentElement.classList.toggle('bh-cinema', cinema);

      // Quantum Ricochet Discs: bounce off viewport walls & platforms, gaining power on every bounce
      for (let i = discs.length - 1; i >= 0; i--) {
        const d = discs[i];
        const prevY = d.y;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.trail.push({ x: d.x, y: d.y });
        if (d.trail.length > 7) d.trail.shift();
        let bounced = false;
        const leftWall = window.scrollX + 10;
        const rightWall = window.scrollX + vw - 10;
        if ((d.x <= leftWall && d.vx < 0) || (d.x >= rightWall && d.vx > 0)) {
          d.vx = -d.vx;
          d.x = clamp(d.x, leftWall, rightWall);
          bounced = true;
        }
        if (!bounced) {
          for (const p of platforms) {
            if (d.x < p.x0 || d.x > p.x1) continue;
            const h = heightAt(p, d.x);
            if ((prevY <= h && d.y >= h && d.vy > 0) || (prevY >= h && d.y <= h && d.vy < 0)) {
              d.vy = -d.vy;
              d.y = h + Math.sign(d.vy) * 4;
              bounced = true;
              break;
            }
          }
        }
        if (bounced) {
          d.bounces++;
          d.dmg += d.bounceBonus;
          burst(d.x, d.y, 6, 0.7);
          damageAt(d.x, d.y, 'slash', Math.sign(d.vx) || 1, Math.atan2(d.vy, d.vx), 0.55);
          playSfx('discBounce', { bounces: d.bounces, pan: panAt(d.x) });
          if (d.bounces > d.maxBounces) { discs.splice(i, 1); continue; }
        }
        if (phase === 'fighting' && !me.dead && me.act !== 'roll' && now >= d.hitCd) {
          const k = knightBox();
          if (d.x > k.l - 8 && d.x < k.r + 8 && d.y > k.t - 8 && d.y < k.b + 8) {
            const shielded = me.state === 'block' && d.bounces === 0 && (d.x - me.x) * me.dir > 0;
            if (now < me.invulnUntil || shielded) {
              d.vx = -d.vx;
              d.bounces++;
              d.hitCd = now + 180;
              ricochet(d.x, d.y, now);
            } else {
              hurtKnight(d.dmg, d.x, d.y, Math.sign(d.vx) || 1, now);
              if (d.bounces >= 2) stagger(now, 600);
              d.hitCd = now + 260;
              d.vx = -d.vx * 0.95;
              d.vy = -Math.abs(d.vy) - 120;
              d.bounces++;
              if (d.bounces > d.maxBounces) { discs.splice(i, 1); continue; }
            }
          }
        }
        if (now > d.until) discs.splice(i, 1);
      }
      for (let i = bolts.length - 1; i >= 0; i--) if (now > bolts[i].until) bolts.splice(i, 1);

      for (let i = daggers.length - 1; i >= 0; i--) {
        const d = daggers[i];
        d.vy += G * 0.12 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        let gone = false;
        if (phase === 'fighting' && overlap({ l: d.x - 3 * s, r: d.x + 3 * s, t: d.y - 3 * s, b: d.y + 3 * s }, playerBox())) {
          gone = hurtPlayer(1, d.x - d.vx, now) || now < pl.invulnUntil;
        }
        const dx = d.x - window.scrollX;
        const dy = d.y - window.scrollY;
        if (!gone && (now > d.until || dx < -40 || dx > vw + 40 || dy > vh + 40)) {
          if (dx > 0 && dx < vw && dy > 0 && dy < vh) damageAt(d.x, d.y, 'slash', Math.sign(d.vx), Math.atan2(d.vy, d.vx), 0.4);
          gone = true;
        }
        if (gone) daggers.splice(i, 1);
      }
      for (let i = swords.length - 1; i >= 0; i--) {
        const w = swords[i];
        if (w.stuck) {
          if (now > w.stuck) swords.splice(i, 1);
          continue;
        }
        if (now < w.fallAt) continue;
        if (!w.y) w.y = window.scrollY + headerBottom() - 20;
        w.y += 1500 * dt;
        if (phase === 'fighting') strike({ l: w.x - 3 * s, r: w.x + 3 * s, t: w.y - 14 * s, b: w.y }, 1, now, false);
        if (w.y >= w.ground) {
          w.y = w.ground;
          w.stuck = now + 700;
          burst(w.x, w.ground, 6, 0.5);
          addMark('crack', w.x, w.ground - 3, 0);
        }
      }
      if (phase === 'fighting' && track) {
        track.seconds += dt;
        track.totalFrames = (track.totalFrames || 0) + 1;
        if (!pl.on) track.airFrames = (track.airFrames || 0) + 1;
        const id = fight.get().weapon;
        track.weapons[id] = (track.weapons[id] || 0) + dt;
        if (Math.abs(pl.y - me.y) < 60) {
          track.rangeSum += Math.abs(pl.x - me.x);
          track.rangeN++;
        }
        // Live mid-fight adaptation: re-evaluate every 2.6s so he learns inside the current battle!
        if (baseMemory && track.seconds >= 2.5 && now - me.lastAdaptAt >= 2600) {
          me.lastAdaptAt = now;
          const adapted = think(adaptLive(baseMemory, track));
          if (adapted.lesson !== brain.lesson) fight.set({ lesson: adapted.lesson });
          brain = adapted;
        }
      }
      // progress toward the soldier only counts while he is free to move
      if (me.act) {
        me.progressAt = now;
        me.anchor = null;
      }
      me.trail = me.trail.filter((t) => t.until > now);
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        const step = ROCKET_V * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.left -= step;
        if (Math.random() < 0.7) bits.push({ x: r.x - Math.cos(r.a) * 10, y: r.y - Math.sin(r.a) * 10, vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 40, life: 0.25 });
        const k = knightBox();
        const onKnight = phase === 'fighting' && !me.dead && me.act !== 'roll' && r.x > k.l && r.x < k.r && r.y > k.t && r.y < k.b;
        const cx = r.x - window.scrollX;
        const cy = r.y - window.scrollY;
        if (onKnight || r.left <= 0) {
          explode(r.x, r.y, now);
          rockets.splice(i, 1);
        } else if (cx < -200 || cx > vw + 200 || cy < -200 || cy > vh + 200) rockets.splice(i, 1);
      }
      // crossbow bolts: they drop, stick in the page, and a head shot pins him
      for (let i = arrows.length - 1; i >= 0; i--) {
        const b = arrows[i];
        const steps = 3;
        let gone = false;
        for (let k = 0; k < steps && !gone; k++) {
          const py = b.y;
          b.vy += G * 0.32 * (dt / steps);
          b.x += b.vx * (dt / steps);
          b.y += b.vy * (dt / steps);
          const w = WEAPON.crossbow;
          if (projectileHit(w, b.x, b.y, b.vx, now)) {
            if (b.y < me.y - BODY.head * s && !me.dead) { stagger(now, 900); burst(b.x, b.y, 10, 0.9); }
            gone = true;
          } else if (b.vy > 0 && lineBelow(b.x, py, b.y)) {
            damageAt(b.x, b.y, 'bolt', Math.sign(b.vx) || 1, Math.atan2(b.vy, b.vx), 0.8);
            burst(b.x, b.y, 3, 0.4);
            gone = true;
          }
        }
        const cx = b.x - window.scrollX;
        if (gone || now > b.until || cx < -200 || cx > vw + 200) arrows.splice(i, 1);
      }
      // flame puffs slow down, swell and burn out; the hot one sets him alight
      for (let i = flames.length - 1; i >= 0; i--) {
        const f = flames[i];
        f.vx *= 1 - Math.min(1, dt * 2.2);
        f.vy = f.vy * (1 - Math.min(1, dt * 2.2)) - 140 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
        if (f.hot && projectileHit(WEAPON.flamer, f.x, f.y, f.vx, now, { wraps: true })) {
          f.hot = false;
          me.burnUntil = now + WEAPON.flamer.burn;
        }
        if (f.life <= 0) {
          if (f.hot && Math.random() < 0.08) damageAt(f.x, f.y, 'crack', Math.sign(f.vx) || 1, Math.atan2(f.vy, f.vx), 0.6);
          flames.splice(i, 1);
        }
      }
      if (phase === 'fighting' && !me.dead && now < (me.burnUntil || 0) && now > (me.burnTick || 0)) {
        me.burnTick = now + 320;
        hurtKnight(0.35, me.x, me.y - 20 * s, 1, now, true);
        bits.push({ x: me.x + (Math.random() - 0.5) * 18 * s, y: me.y - Math.random() * 30 * s, vx: 0, vy: -120, life: 0.35 });
      }
      // grenades: lobbed, bounce on the lines, burst on him or when the fuse runs out
      for (let i = grenades.length - 1; i >= 0; i--) {
        const g = grenades[i];
        const py = g.y;
        g.vy += G * 0.75 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        const w = WEAPON.launcher;
        const k = knightBox();
        const onKnight = phase === 'fighting' && !me.dead && me.act !== 'roll' && g.x > k.l && g.x < k.r && g.y > k.t && g.y < k.b;
        const hit = g.vy > 0 ? lineBelow(g.x, py, g.y) : null;
        if (hit) {
          g.y = hit.h - 1;
          g.bounces++;
          g.vy = g.bounces > 2 ? 0 : -g.vy * 0.42;
          g.vx *= g.bounces > 2 ? 0.5 : 0.72;
          if (g.bounces <= 2) playSfx('discBounce', { pan: panAt(g.x) });
        }
        const cy = g.y - window.scrollY;
        if (onKnight || now >= g.at) {
          explode(g.x, g.y, now, w);
          grenades.splice(i, 1);
        } else if (cy > vh + 400) grenades.splice(i, 1);
      }
      for (let i = blasts.length - 1; i >= 0; i--) if (now - blasts[i].at > 280) blasts.splice(i, 1);
      for (let i = tracers.length - 1; i >= 0; i--) if (now > tracers[i].until) tracers.splice(i, 1);
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.vy += G * 0.6 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        if (b.life <= 0) bits.splice(i, 1);
      }
      for (let i = shells.length - 1; i >= 0; i--) {
        const sh = shells[i];
        sh.vy += 1900 * dt;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.life -= dt;
        if (sh.life <= 0) shells.splice(i, 1);
      }

    };

    const tick = (t) => {
      const now = t + clockOffset;
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      update(now, dt);
      draw(now);
      // kneeling on a still page he needs no 60 frames a second: look around ten times, and get up on a scroll
      if (phase === 'idle' && me.state === 'sit' && still > 1 && fight.get().phase === 'idle') {
        raf = 0;
        nap = window.setTimeout(wakeUp, 100);
      } else raf = requestAnimationFrame(tick);
    };
    const wakeUp = () => {
      window.clearTimeout(nap);
      nap = 0;
      if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
    };

    // ── input ──────────────────────────────────────────────────
    const inUi = (e) => e.target instanceof Element && e.target.closest('.fight-hud, .fight-pad');
    // While fighting, the page under the cursor is a target, not a page:
    // no links, no text selection, no dragging, no context menu.
    const blockIfFighting = (e) => {
      if (fightingNow() && !inUi(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onMove = (e) => {
      if (e.pointerType === 'mouse' || !fightingNow()) pointer = { cx: e.clientX, cy: e.clientY };
    };
    const onDown = (e) => {
      if (e.pointerType === 'mouse') pointer = { cx: e.clientX, cy: e.clientY };
      if (!fightingNow() || inUi(e)) return;
      unlockAudio();
      e.preventDefault();
      if (e.button === 2) { startReload(clock()); return; }
      if (e.button === 0 && e.pointerType === 'mouse') gun.firing = true;
    };
    const onUp = () => {
      if (gun.chargeStart && weapon().kind === 'railgun') releaseRailgun(clock());
      gun.firing = false;
    };
    const KEYMAP = {
      a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right',
      w: 'jump', arrowup: 'jump', ' ': 'jump', s: 'down', arrowdown: 'down',
      shift: 'dash', r: 'reload', escape: 'stop', q: 'next', e: 'next',
    };
    const onKey = (e) => {
      if (!fightingNow()) return;
      const slot = WEAPONS.find((w) => w.key === e.key.toLowerCase());
      if (slot) {
        e.preventDefault();
        swap(slot.id, clock());
        return;
      }
      const k = KEYMAP[e.key.toLowerCase()];
      if (!k) return;
      e.preventDefault();
      const now = clock();
      if (k === 'left' || k === 'right') keys[k] = true;
      else if (k === 'down') keys.down = true;
      else if (k === 'jump') {
        keys.jumpHeld = true;
        if (!e.repeat) pl.buffer = now + 140;
      } else if (k === 'dash' && !e.repeat) tryDash(now);
      else if (k === 'reload') startReload(now);
      else if (k === 'next' && !e.repeat) cycle(e.key.toLowerCase() === 'q' ? -1 : 1, now);
      else if (k === 'stop') fight.set({ phase: 'idle' });
    };
    const onKeyUp = (e) => {
      const k = KEYMAP[e.key.toLowerCase()];
      if (k === 'left' || k === 'right') keys[k] = false;
      else if (k === 'down') keys.down = false;
      else if (k === 'jump') keys.jumpHeld = false;
    };
    const release = () => {
      stopChargeLoop();
      gun.firing = false;
      keys.left = false;
      keys.right = false;
      keys.down = false;
      keys.jumpHeld = false;
    };
    let wheelAt = 0;
    const onWheel = (e) => {
      if (!fightingNow() || inUi(e)) return;
      e.preventDefault();
      const now = clock();
      if (now - wheelAt < 160 || Math.abs(e.deltaY) < 4) return;
      wheelAt = now;
      cycle(e.deltaY > 0 ? 1 : -1, now);
    };
    const onVisibility = () => {
      release();
      if (document.hidden) {
        stopAllLoops();
        cancelAnimationFrame(raf);
        window.clearTimeout(nap);
        raf = 0;
        nap = 0;
      } else if (!raf) {
        last = clock();
        raf = requestAnimationFrame(tick);
      }
    };

    resize();
    const listeners = [
      [window, 'resize', resize],
      [window, 'scroll', wakeUp, { passive: true }],
      [window, 'pointermove', onMove, { passive: true }],
      [document, 'pointerdown', onDown, true],
      [window, 'pointerup', onUp, true],
      [window, 'pointercancel', onUp, true],
      [window, 'blur', release],
      [document, 'mousedown', blockIfFighting, true],
      [document, 'click', blockIfFighting, true],
      [document, 'auxclick', blockIfFighting, true],
      [document, 'contextmenu', blockIfFighting, true],
      [document, 'dragstart', blockIfFighting, true],
      [document, 'selectstart', blockIfFighting, true],
      [window, 'keydown', onKey],
      [window, 'wheel', onWheel, { passive: false }],
      [window, 'keyup', onKeyUp],
      [document, 'visibilitychange', onVisibility],
    ];
    for (const [target, type, fn, opt] of listeners) target.addEventListener(type, fn, opt);
    const vv = window.visualViewport;
    if (vv) vv.addEventListener('resize', resize);
    raf = requestAnimationFrame(tick);
    if (import.meta.env?.DEV) {
      window.__knight = me;
      window.__holes = blackholes;
      window.__player = pl;
      window.__knightPlatforms = () => platforms;
      window.__fight = fight;
      window.__gun = gun;
      window.__keys = keys;
      window.__hit = hitElement;
      // run the game for `seconds` of game time in fixed steps, without waiting for frames;
      // onStep(now, i) can steer the soldier through window.__keys and window.__player
      window.__sim = (seconds, stepMs = 16, onStep) => {
        let t = clock();
        const n = Math.round((seconds * 1000) / stepMs);
        for (let i = 0; i < n; i++) {
          t += stepMs;
          if (onStep && onStep(t, i) === false) break;
          update(t, stepMs / 1000);
        }
        clockOffset = t - performance.now();
        last = t;
        draw(t);
        return t;
      };
      window.__clock = clock;
      window.__heightAt = heightAt;
    }

    return () => {
      releaseAll();
      document.documentElement.classList.remove('bh-cinema', 'bh-space-on');
      bhFx?.destroy();
      stopAllLoops();
      cancelAnimationFrame(raf);
      window.clearTimeout(nap);
      root.classList.remove('is-fighting');
      window.lenis?.start?.();
      for (const [target, type, fn, opt] of listeners) target.removeEventListener(type, fn, opt);
      if (vv) vv.removeEventListener('resize', resize);
      if (import.meta.env?.DEV) {
        for (const k of ['__knight', '__player', '__knightPlatforms', '__fight', '__gun', '__keys', '__hit', '__heightAt', '__sim', '__clock']) delete window[k];
      }
    };
  }, []);

  return <canvas ref={canvasRef} className="runner" aria-hidden="true" />;
}
