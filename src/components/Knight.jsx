import { useEffect, useRef } from 'react';
import {
  FRAMES, BANG, BODY, H, AX, PLAYER_FRAMES, PLAYER_BODY, SHOULDER,
} from '../game/knightSprites';
import { fight, controls, KNIGHT_MAX, phaseFor, selectWeapon } from '../game/fightStore';
import { WEAPON, WEAPONS } from '../game/weapons';
import { learn, levelOf, favouriteWeapon, loadMemory, MAX_LEVEL } from '../game/knightMemory';
import { targetAt, hitElement, addMark, layoutOf } from '../game/damage';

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

const RUN = 290;
const JUMP_V = 960;
const AIR_JUMP_V = 860;
const DASH_V = 940;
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
  const add = (el, edge) => {
    const { rect, matrix } = layoutOf(el, memo);
    const y = edge(rect);
    if (rect.right - rect.left < 40) return;
    let a = { x: rect.left, y };
    let b = { x: rect.right, y };
    if (matrix) {
      a = matrix.transformPoint(a);
      b = matrix.transformPoint(b);
      if (a.x > b.x) [a, b] = [b, a];
    }
    list.push({ x0: a.x + sx, x1: b.x + sx, ya: a.y + sy, yb: b.y + sy, y: Math.round((a.y + b.y) / 2 + sy), el });
  };
  const visible = (el) => el.getClientRects().length > 0;
  const tops = (sel) => document.querySelectorAll(sel).forEach((el) => { if (visible(el)) add(el, (r) => r.top); });
  const bottoms = (sel) => document.querySelectorAll(sel).forEach((el) => { if (visible(el)) add(el, (r) => r.bottom - 1); });

  document.querySelectorAll('.section').forEach((el) => {
    if (el.closest('.games-band') || !visible(el)) return; // the band's own edge is the line there
    const cs = getComputedStyle(el);
    const pl = parseFloat(cs.paddingLeft);
    const pr = parseFloat(cs.paddingRight);
    const pt = parseFloat(cs.paddingTop);
    const { rect } = layoutOf(el, memo);
    if (rect.right - rect.left - pl - pr < 40) return;
    const y = Math.round(rect.top + pt + sy);
    list.push({ x0: rect.left + pl + sx, x1: rect.right - pr + sx, ya: y, yb: y, y, el });
  });
  tops('.facts, .games-band, .skills > div, .project-media, .table li, .entry:not(:first-child), .gh-heatmap-card, .armory, .colophon');
  bottoms('.table, .entries, .field input, .field textarea');
  // the bottom of the page is a floor, so nobody falls out of the world
  const doc = document.documentElement;
  const fy = doc.scrollHeight - 28;
  list.push({ x0: 0, x1: doc.clientWidth, ya: fy, yb: fy, y: fy, el: doc, floor: true });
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
    };
    const rockets = [];
    const blasts = [];

    const me = {
      x: 0, y: 0, vx: 0, vy: 0, dir: 1,
      on: null, ignore: null, ignoreUntil: 0, placed: false,
      state: 'stand', step: 0, stepTime: 0,
      act: null, actUntil: 0, target: 0, combo: 0,
      attackReady: 0, guardReady: 0, lungeReady: 0, slamReady: 0, waveReady: 0, spinReady: 0,
      flinch: 0, hitTimes: [], bangUntil: 0, dead: false, phase: 1, invulnUntil: 0, spinFlip: 0,
      bashReady: 0, riseReady: 0, daggerReady: 0, rainReady: 0, rollReady: 0, rollDir: 1, feint: 0,
      progressAt: 0, anchor: null, unsticks: [], trail: [],
    };
    // how he fights this time: worked out from what he remembers of you (see knightMemory.js)
    let brain = { level: 0, iq: 0, lead: 0.08, react: 1, dodge: 0.12, feint: 0, antiAir: 0, rush: 1, ranged: 1, lesson: 'first' };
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
      dpr = Math.min(2, window.devicePixelRatio || 1);
      vw = window.innerWidth;
      vh = window.innerHeight;
      cell = Math.max(2, Math.round((vw < 700 ? 1.5 : 2) * dpr));
      s = cell / dpr;
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      platforms = readPlatforms();
    };
    const headerBottom = () => document.querySelector('.header')?.getBoundingClientRect().bottom || 56;
    const band = () => ({
      top: window.scrollY + Math.max(headerBottom() + 60, vh * 0.3),
      bottom: window.scrollY + vh * 0.88,
    });
    const knightBox = () => ({ l: me.x + BODY.left * s, r: me.x + BODY.right * s, t: me.y - BODY.top * s, b: me.y });
    const playerBox = () => ({ l: pl.x + PLAYER_BODY.left * s, r: pl.x + PLAYER_BODY.right * s, t: pl.y - PLAYER_BODY.top * s, b: pl.y });
    // a box in front of the knight, in sprite pixels: from `a` to `b` ahead of him, `top` to `bottom` above his feet
    const ahead = (a, b, top, bottom) => {
      const x0 = me.x + me.dir * a * s;
      const x1 = me.x + me.dir * b * s;
      return { l: Math.min(x0, x1), r: Math.max(x0, x1), t: me.y - top * s, b: me.y - bottom * s };
    };
    const rage = () => 1 - 0.4 * (1 - fight.get().knightHp / KNIGHT_MAX);
    const fightingNow = () => phase === 'intro' || phase === 'fighting';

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
        if (b.ignore && p.el === b.ignore.el && now < b.ignoreUntil) continue;
        if (b.x < p.x0 || b.x > p.x1) continue;
        const h = heightAt(p, b.x);
        if (prevY <= h + 3 && b.y >= h) {
          b.y = h;
          b.vy = 0;
          b.on = p;
          return p;
        }
      }
      return null;
    };
    // keep a body on its line when the layout moves; false if the line is gone
    const follow = (b) => {
      const fresh = platforms.find((p) => p.el === b.on.el && p.x0 === b.on.x0) || platforms.find((p) => p.el === b.on.el);
      if (!fresh) { b.on = null; return false; }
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
      me.state = 'jump';
    };

    const drop = (vx) => {
      me.ignore = me.on;
      me.ignoreUntil = clock() + 250;
      me.on = null;
      me.vy = 60;
      me.vx = vx;
      me.state = 'fall';
    };

    const walk = (want, speed, dt) => {
      if (Math.abs(want - me.x) <= 3) return false;
      me.dir = want > me.x ? 1 : -1;
      me.x += me.dir * Math.min(speed * dt, Math.abs(want - me.x));
      me.state = 'run';
      return true;
    };

    const moveToward = (target, tx, speed, dt) => {
      const p = me.on;
      const lo = Math.max(target.x0, p.x0) + 12;
      const hi = Math.min(target.x1, p.x1) - 12;
      const shared = lo < hi;
      const want = shared ? clamp(tx, lo, hi) : target.x0 > p.x1 ? p.x1 - 6 : p.x0 + 6;
      if (walk(want, speed, dt)) return;
      if (target.y > me.y) drop(shared ? 0 : me.dir * 160);
      else jumpTo(target, shared ? me.x : clamp(tx, target.x0 + 20, target.x1 - 20));
    };

    const pick = (down) => {
      const b = band();
      const inBand = platforms.filter((p) => p.y >= b.top && p.y <= b.bottom && p.el !== me.on?.el && !p.floor);
      const reach = (p) => (me.x < p.x0 ? p.x0 - me.x : me.x > p.x1 ? me.x - p.x1 : 0);
      const best = (list) => {
        if (!list.length) return null;
        const level = down ? list[0].y : list[list.length - 1].y;
        return list.filter((p) => Math.abs(p.y - level) < 8).sort((a, c) => reach(a) - reach(c))[0];
      };
      const solid = platforms.filter((p) => !p.floor);
      if (down) return best(inBand.filter((p) => p.y > me.y + 4)) || best(solid.filter((p) => p.y > me.y + 4));
      return best(inBand.filter((p) => p.y < me.y - 4)) || best(solid.filter((p) => p.y < me.y - 4));
    };

    // ── calm mode ───────────────────────────────────────────────
    const calm = (dt) => {
      const b = band();
      // After a long jump through the page, catch up at once instead of climbing line by line.
      if (Math.abs(me.y - (window.scrollY + vh / 2)) > vh * 2.5 && still > 0.3) {
        const near = platforms.find((p) => p.y >= b.top && p.y <= b.bottom && !p.floor);
        if (near) {
          me.on = near;
          me.y = near.y;
          me.x = clamp(me.x, near.x0 + 20, near.x1 - 20);
          me.y = heightAt(near, me.x);
        }
      }
      const p = me.on;
      const resting = still > 0.6;
      const goal = me.y < b.top && (scrollDir > 0 || resting) ? 'down'
        : me.y > b.bottom && (scrollDir < 0 || resting) ? 'up'
        : null;
      if (goal) {
        const target = pick(goal === 'down');
        // Only change lines for one inside the band, unless he has already left the screen:
        // where lines are far apart (narrow screens) he would otherwise bounce between two of them.
        const sy = window.scrollY;
        const visible = me.y > sy + headerBottom() + 30 && me.y < sy + vh - 10;
        if (target && ((target.y >= b.top && target.y <= b.bottom) || !visible)) {
          idle = 0;
          moveToward(target, me.x, 520, dt);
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
        const target = want * RUN;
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
        } else if (pl.airJumps > 0) {
          pl.airJumps--;
          pl.vy = -AIR_JUMP_V;
          pl.buffer = 0;
          burst(pl.x, pl.y, 4, 0.4);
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
          pl.airJumps = 1;
          if (prevY < pl.y - 1 && pl.vy === 0) burst(pl.x, pl.y, 2, 0.3);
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
      fight.set({ reloading: true });
      gun.reloadUntil = now + w.reload;
      if (w.kind !== 'rocket') {
        const m = gunPoint(w.pivot[0] + 6, w.pivot[1] + 3, now);
        shells.push({ x: m.x, y: m.y, vx: gun.flip * 40, vy: 60, life: 1.2, big: true });
      }
    };

    const swap = (id, now) => {
      if (!WEAPON[id] || id === fight.get().weapon || pl.dead) return;
      selectWeapon(id);
      const w = WEAPON[id];
      gun.reloadUntil = 0;
      gun.bloom = w.bloom ? w.bloom[0] : 0;
      gun.swingUntil = 0;
      gun.next = Math.max(gun.next, now + 220); // a moment to bring it up
      gun.swapAt = now;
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
          if (now < me.invulnUntil || (!pierce && (shielded || me.act === 'spin'))) {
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

    const explode = (x, y, now) => {
      const w = WEAPON.rpg;
      burst(x, y, 40, 1.7);
      shake = Math.max(shake, 0.45);
      blasts.push({ x, y, at: now, r: w.radius });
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
      let hit = false;
      if (phase === 'fighting' && !me.dead && overlap(box, knightBox())) {
        hit = true;
        const k = knightBox();
        const hx = clamp(c.x, k.l, k.r);
        const hy = clamp(c.y, k.t, k.b);
        const shielded = me.state === 'block' && (pl.x - me.x) * me.dir > 0;
        if (shielded || now < me.invulnUntil) {
          ricochet(hx, hy, now);
          if (big && shielded) stagger(now, 600);
        } else {
          hurtKnight(big ? w.finisher : w.dmg, hx, hy, pl.dir, now);
          if (big) { stagger(now); shove(pl.dir, 12); }
        }
      }
      if (!hit) damageAt(c.x + pl.dir * r * 0.4, c.y, 'slash', pl.dir, gun.ang + gun.flip * 0.6, 0.7);
      fight.set({ shots: st.shots + 1 });
    };

    const fire = (now) => {
      const w = weapon();
      if (pl.dead) return;
      if (w.kind === 'blade') { slash(now); return; }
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
      if (w.kind === 'rocket') {
        rockets.push({ x: m.x, y: m.y, vx: Math.cos(base) * ROCKET_V, vy: Math.sin(base) * ROCKET_V, left: dist, a: base });
        pl.vx -= Math.cos(base) * 160; // the backblast
      } else if (w.kind === 'pellets') {
        shots = w.pellets;
        let hits = 0;
        for (let i = 0; i < w.pellets; i++) {
          if (bullet(w, m, base + (Math.random() * 2 - 1) * w.spread, w.range * (0.85 + Math.random() * 0.3), now)) hits++;
        }
        if (hits >= 4) { stagger(now, 450); shove(Math.sign(me.x - pl.x) || 1, hits * 2.5); }
      } else {
        const a = base + (Math.random() * 2 - 1) * gun.bloom;
        gun.bloom = Math.min(w.bloom[2], gun.bloom + w.bloom[1]);
        bullet(w, m, a, w.kind === 'pierce' ? Math.max(dist, 1800) : dist, now);
      }
      fight.set({ ammo: st.ammo - 1, shots: st.shots + shots });
      if (st.ammo - 1 <= 0) startReload(now); // the last round out, the next one in
    };

    // ── the knight in a fight ───────────────────────────────────
    const quake = (x, p, dirs, now) => {
      if (!p) return;
      for (const dir of dirs) quakes.push({ x, y: heightAt(p, x), p, dir, speed: me.phase === 3 ? 720 : 560, until: now + 1800, travelled: 0 });
      burst(x, heightAt(p, x), 14, 0.9);
      shake = 0.2;
    };

    const hurtKnight = (dmg, x, y, dir, now) => {
      const st = fight.get();
      const hp = Math.max(0, st.knightHp - dmg);
      fight.set({ knightHp: hp, hits: st.hits + 1 });
      me.flinch = now + 80;
      hitMark = { until: now + 120, big: dmg > 1 };
      burst(x, y, dmg > 1 ? 8 : 4, 0.7);
      me.hitTimes.push(now);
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
        fight.set({ phase: 'won' });
        return;
      }
      // a new phase: he roars, shakes off the damage and the line shakes with him
      const next = phaseFor(hp);
      if (next > me.phase) {
        me.phase = next;
        fight.set({ knightPhase: next });
        me.act = 'roar';
        me.actUntil = now + 1300;
        me.invulnUntil = now + 1300;
        me.state = 'victory';
        me.bangUntil = now + 1300;
        me.hitTimes = [];
        if (me.on) quake(me.x, me.on, [-1, 1], now);
        flash();
        return;
      }
      if (me.on && !me.act) me.x = clamp(me.x + dir * 2, me.on.x0 + 8, me.on.x1 - 8);
      const canGuard = me.on && (!me.act || me.act === 'recover');
      if (canGuard && me.hitTimes.length >= (brain.rush > 1.2 ? 3 : 4) && now > me.guardReady) {
        me.act = 'guard';
        me.actUntil = now + 900 + Math.random() * 600;
        me.guardReady = now + 2800 * rage();
        me.state = 'block';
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
      const feint = weapon().kind === 'blade' ? Math.max(brain.feint, 0.12 + 0.3 * brain.iq) : brain.feint;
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
      me.actUntil = now + 280;
      me.rollDir = dir;
      me.dir = dir;
      me.rollReady = now + 1900 - 600 * brain.iq;
      me.state = 'sit';
    };
    const startBash = (now) => {
      windup('bash-windup', 200 * rage() + 60, now);
      me.state = 'block';
      me.bashReady = now + 2600 * rage();
    };
    const startRise = (now) => {
      windup('rise-windup', 260 * rage(), now);
      me.riseReady = now + 1900 * rage();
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
      return Math.abs(a.x - me.x) < 60 && a.y > me.y - 40 * s && a.y < me.y + 10;
    };
    const rocketThreat = () => rockets.find((r) => {
      if (r.seen) return false;
      const dx = me.x - r.x;
      const near = Math.hypot(dx, me.y - 14 * s - r.y) < 340 && Math.sign(dx) === Math.sign(r.vx);
      if (near) r.seen = true; // he decides once per rocket
      return near;
    });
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
        default:
          me.attackReady = Math.max(me.attackReady, now + 250 * rage());
          me.act = null;
          me.state = 'stand';
      }
    };

    // the line the soldier stands on, or the one under him
    const lineFor = (x, y) => {
      if (pl.on && !pl.on.floor) return pl.on;
      const under = platforms.filter((p) => x >= p.x0 - 30 && x <= p.x1 + 30 && heightAt(p, x) >= y - 8);
      return under[0] || null;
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

      // dodge: a rocket on its way, or a sniper's laser resting on him
      if (now > me.rollReady) {
        const threat = rocketThreat();
        if (threat && Math.random() < B.dodge) { startRoll(Math.sign(me.x - threat.x) || -me.dir, now); return; }
        if (held.kind === 'pierce' && !fight.get().reloading && laserOnMe() && now > gun.next - 400 && roll(B.dodge * 1.3)) {
          startRoll(Math.random() < 0.6 ? me.dir : -me.dir, now);
          return;
        }
      }
      // close enough to cut, or to shove with the shield
      if (adx < 17 * s && above > -10 && above < 30 * s && now > me.attackReady) {
        if (now > me.bashReady && Math.random() < 0.22 + 0.2 * B.iq) startBash(now);
        else startCombo(now);
        return;
      }
      // the soldier right above him: a rising cut
      if (above > 40 && above < 200 && adx < 80 && now > me.riseReady && roll(1.6 + B.antiAir)) { startRise(now); return; }
      if (level && adx > 26 * s && adx < 400 && now > me.lungeReady && roll((me.phase === 1 ? 1.3 : 0.8) * B.rush)) {
        windup('lunge-windup', 320 * rage(), now);
        me.target = predict(B.lead) - me.dir * 4 * s;
        me.lungeReady = now + 2400 * rage();
        return;
      }
      // daggers for a soldier who keeps his distance or camps on another line
      if ((me.phase >= 2 || B.level >= 3) && adx > 140 && now > me.daggerReady && roll((level ? 0.45 : 0.9) * B.ranged)) {
        windup('dagger-windup', 380 * rage(), now);
        me.daggerReady = now + 3000 * rage();
        return;
      }
      if (me.phase >= 2 && adx < 480 && now > me.slamReady && roll(me.phase === 3 ? 0.9 : 0.6)) {
        const target = lineFor(pl.x, pl.y);
        if (target && pl.y <= me.y + 4) {
          me.act = 'slam';
          me.slamReady = now + 3600 * rage();
          jumpTo(target, clamp(predict(B.lead + 0.15), target.x0 + 20, target.x1 - 20), 140);
          me.state = 'windup';
          return;
        }
      }
      if (me.phase >= 2 && level && adx > 150 && now > me.waveReady && roll(me.phase === 3 ? 1.4 : 1)) {
        windup('wave-windup', 420 * rage(), now);
        me.waveReady = now + 2600 * rage();
        return;
      }
      if (me.phase === 3 && level && adx < 320 && now > me.spinReady && roll(1.2)) {
        windup('spin-windup', 450, now);
        me.spinReady = now + 4500;
        return;
      }
      if ((me.phase === 3 || (me.phase === 2 && B.level >= 5)) && now > me.rainReady && roll(0.5)) {
        windup('rain-windup', 650, now);
        me.state = 'victory';
        return;
      }

      // moving: to the soldier's line (across gaps too), or along his own toward him
      const target = lineFor(pl.x, pl.y);
      if (target && target.el !== p.el) moveToward(target, predict(B.lead * 0.5), speed * 1.3, dt);
      else if (!(adx > 12 * s && walk(clamp(pl.x - me.dir * 10 * s, p.x0 + 8, p.x1 - 8), speed, dt))) me.state = 'stand';
      // a clever knight rolls in to close a long gap
      if (!me.act && B.iq > 0.3 && level && adx > 260 && now > me.rollReady && roll(0.5 * B.iq)) startRoll(me.dir, now);
    };

    // back into view from the top of the screen, a little way from the soldier
    const dropIn = (now) => {
      const room = pl.x - window.scrollX > vw / 2 ? -1 : 1;
      me.on = null;
      me.act = null;
      me.x = clamp(pl.x + room * Math.min(320, vw * 0.4), 20, root.clientWidth - 20);
      me.y = window.scrollY + headerBottom() + 10;
      me.vx = 0;
      me.vy = 0;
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
        brain = think(fight.get().memory || loadMemory());
        fight.set({ knightLevel: brain.level, lesson: brain.lesson });
        track = { seconds: 0, weapons: {}, rangeSum: 0, rangeN: 0, jumps: 0, dashes: 0, parries: 0, done: false };
        daggers.length = 0;
        swords.length = 0;
        me.trail = [];
        me.bashReady = now + 1500;
        me.riseReady = now + 1000;
        me.daggerReady = now + 2500;
        me.rainReady = now + 3000;
        me.rollReady = now + 1000;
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
        gun.bloom = weapon().bloom?.[0] || 0;
        me.dead = false;
        me.act = null;
        me.phase = 1;
        me.flinch = 0;
        me.hitTimes = [];
        me.invulnUntil = 0;
        me.attackReady = now + 800;
        me.lungeReady = now + 2000;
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
      } else if (next === 'lost') {
        remember('lost');
        me.act = null;
        if (me.on) me.state = 'victory';
        daggers.length = 0;
        swords.length = 0;
      } else if (next === 'won') {
        remember('won');
        daggers.length = 0;
        swords.length = 0;
      } else if (next === 'idle') {
        remember('left');
        me.dead = false;
        me.act = null;
        me.state = 'stand';
        pl.active = false;
        waves.length = 0;
        quakes.length = 0;
        daggers.length = 0;
        swords.length = 0;
      }
    };

    // ── knight physics ─────────────────────────────────────────
    const fly = (dt, now) => {
      const prevY = me.y;
      me.vy = Math.min(FALL_MAX, me.vy + G * dt);
      me.x += me.vx * dt;
      me.y += me.vy * dt;
      if (me.act === 'slam') me.state = me.vy < 0 ? 'windup' : 'thrust';
      else if (me.act === 'rise') {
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
      else if (me.act === 'slam') {
        strike({ l: me.x - 14 * s, r: me.x + 14 * s, t: me.y - 24 * s, b: me.y + 2 }, 2, now);
        quake(me.x, p, [-1, 1], now);
        damageAt(me.x, me.y, 'crack', 1);
        me.act = 'recover';
        me.actUntil = now + 520;
        me.state = 'stand';
      } else if (me.act === 'rise') {
        me.act = 'recover';
        me.actUntil = now + 380 * rage();
        me.state = 'stand';
      } else if (me.act === 'roar') me.state = 'victory';
      else me.state = phase === 'lost' ? 'victory' : 'stand';
    };

    // what the knight makes of you, from his memory
    const think = (memory) => {
      const level = levelOf(memory);
      const iq = level / MAX_LEVEL;
      const fav = favouriteWeapon(memory);
      const b = { level, iq, lead: 0.08 + 0.3 * iq, react: 1 + 0.5 * iq, dodge: 0.12 + 0.55 * iq, feint: 0.03 * level, antiAir: 0, rush: 1, ranged: 1, lesson: level ? 'general' : 'first' };
      if (!level) return b;
      if (memory.jumps > 22) { b.antiAir = 1 + 1.5 * iq; b.lesson = 'jumps'; }
      if (memory.range > 420) { b.ranged = 1.5 + iq; b.lesson = 'range'; }
      if (['ak', 'uzi', 'deagle'].includes(fav)) { b.rush = 1.3 + 0.6 * iq; b.lesson = fav; }
      if (fav === 'shotgun') { b.ranged = 1.7 + iq; b.lesson = fav; }
      if (fav === 'sniper') { b.dodge += 0.2; b.rush = 1.2 + 0.5 * iq; b.lesson = fav; }
      if (fav === 'rpg') { b.dodge += 0.25; b.lesson = fav; }
      if (fav === 'katana' || memory.parries > 1.5) { b.feint = 0.2 + 0.45 * iq; b.lesson = 'parry'; }
      b.dodge = Math.min(0.9, b.dodge);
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
      const hideMag = w.kind === 'rocket'
        ? st.ammo <= 0 && (!st.reloading || p < 0.6)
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

    const draw = (now) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff';
      const sy = window.scrollY;
      const quiver = shake > 0 ? Math.round((Math.random() - 0.5) * 6 * shake * 10) / 10 : 0;
      if (quiver) ctx.translate(quiver * dpr, 0);

      const ky = me.y - sy;
      if (me.placed && ky > -120 && ky < vh + 120) {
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
    const update = (now, dt) => {
      frameCount++;
      if (frameCount % (fightingNow() ? 4 : 30) === 0) platforms = readPlatforms();

      // Smoothed signed scroll velocity: single frames jitter while smooth scrolling corrects itself.
      const y = window.scrollY;
      scrollVel += ((y - lastScroll) / Math.max(dt, 0.001) - scrollVel) * Math.min(1, dt * 8);
      scrollSpeed = Math.abs(scrollVel);
      if (scrollSpeed > 25) {
        scrollDir = scrollVel > 0 ? 1 : -1;
        still = 0;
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
        if (me.on) {
          if (follow(me)) {
            me.x = clamp(me.x, me.on.x0 + 8, me.on.x1 - 8);
            if (phase === 'idle') calm(dt);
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

        // He never gets lost: off screen for a moment in a fight, he drops back in.
        if (fighting && !me.dead) {
          const ky = me.y - window.scrollY;
          offscreenFor = ky < -40 || ky > vh + 80 ? offscreenFor + dt : 0;
          if (offscreenFor > 1.2) dropIn(now);
        }
        if (me.y > root.scrollHeight + 200) {
          if (fighting) dropIn(now);
          else place();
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
        if (phase === 'fighting' && firing && now >= gun.next) {
          gun.next = now + w.rate;
          fire(now);
        }
        if (!firing && w.bloom) gun.bloom = Math.max(w.bloom[0], gun.bloom - dt * 0.12);
        if (reloading() && now >= gun.reloadUntil) fight.set({ ammo: w.mag, reloading: false });
      }
      gun.recoil = Math.max(0, gun.recoil - dt * 14);
      shake = Math.max(0, shake - dt);

      // sword waves fly straight; shockwaves run along their line until it ends
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i];
        w.x += w.vx * dt;
        if (phase === 'fighting') strike({ l: w.x - 4 * s, r: w.x + 4 * s, t: w.y - 6 * s, b: w.y + 6 * s }, 1, now, false);
        const wx = w.x - window.scrollX;
        if (now > w.until || wx < -60 || wx > vw + 60) {
          damageAt(w.x - Math.sign(w.vx) * 30, w.y, 'slash', Math.sign(w.vx), 0, 0.6);
          waves.splice(i, 1);
        }
      }
      for (let i = quakes.length - 1; i >= 0; i--) {
        const q = quakes[i];
        const step = q.speed * dt;
        q.x += q.dir * step;
        q.travelled += step;
        q.p = platforms.find((p) => p.el === q.p.el) || q.p;
        q.y = heightAt(q.p, q.x);
        if (q.travelled > 130) {
          q.travelled = 0;
          addMark('crack', q.x, q.y - 4, 0);
        }
        if (phase === 'fighting' && pl.on && pl.on.el === q.p.el && Math.abs(pl.x - q.x) < 7 * s) hurtPlayer(1, q.x - q.dir * 20, now);
        if (q.x < q.p.x0 || q.x > q.p.x1 || now > q.until) quakes.splice(i, 1);
      }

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
        const id = fight.get().weapon;
        track.weapons[id] = (track.weapons[id] || 0) + dt;
        if (Math.abs(pl.y - me.y) < 60) {
          track.rangeSum += Math.abs(pl.x - me.x);
          track.rangeN++;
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
      raf = requestAnimationFrame(tick);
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
      e.preventDefault();
      if (e.button === 2) { startReload(clock()); return; }
      if (e.button === 0 && e.pointerType === 'mouse') gun.firing = true;
    };
    const onUp = () => { gun.firing = false; };
    const KEYMAP = {
      a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right',
      w: 'jump', arrowup: 'jump', ' ': 'jump', s: 'down', arrowdown: 'down',
      shift: 'dash', r: 'reload', escape: 'stop', q: 'next', e: 'next',
    };
    const onKey = (e) => {
      if (!fightingNow()) return;
      const slot = /^[1-9]$/.test(e.key) ? WEAPONS[Number(e.key) - 1] : null;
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
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        last = clock();
        raf = requestAnimationFrame(tick);
      }
    };

    resize();
    const listeners = [
      [window, 'resize', resize],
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
    raf = requestAnimationFrame(tick);
    if (import.meta.env?.DEV) {
      window.__knight = me;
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
      cancelAnimationFrame(raf);
      root.classList.remove('is-fighting');
      window.lenis?.start?.();
      for (const [target, type, fn, opt] of listeners) target.removeEventListener(type, fn, opt);
      if (import.meta.env?.DEV) {
        for (const k of ['__knight', '__player', '__knightPlatforms', '__fight', '__gun', '__keys', '__hit', '__heightAt', '__sim', '__clock']) delete window[k];
      }
    };
  }, []);

  return <canvas ref={canvasRef} className="runner" aria-hidden="true" />;
}
