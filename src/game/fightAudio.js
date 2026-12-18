import { useSyncExternalStore } from 'react';

// Procedural Web Audio synthesizer for the Knight boss fight & Armory rack.
// Completely silent during normal page browsing; only activates on user interaction
// with the weapon rack or inside an active fight.
//
// All tonal cues are anchored around D minor (victory resolves to D add9) so
// rapid exchanges, parries, and exotic weapons blend into one cohesive palette.

const MUTE_KEY = 'fight-audio-muted';
const MASTER_GAIN = 0.56;

const readMuted = () => {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};

let muted = readMuted();
const listeners = new Set();

export const isMuted = () => muted;

export function setMuted(next) {
  muted = Boolean(next);
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  if (masterNode && audioCtx) {
    const t = audioCtx.currentTime;
    masterNode.gain.cancelScheduledValues(t);
    masterNode.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, t, 0.02);
  }
  if (muted) stopChargeLoop();
  listeners.forEach((l) => l());
}

export function toggleMute() {
  setMuted(!muted);
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useFightMute() {
  return useSyncExternalStore(subscribe, isMuted, () => false);
}

// ── Graph state (lazy-created on first gesture) ───────────────
let audioCtx = null;
let masterNode = null;
let busNode = null;
let noiseBank = null;
let softClipCurve = null;
let chargeState = null;
const lastPlayed = new Map();

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const makeSoftClipCurve = (amount = 1.9) => {
  const n = 1024;
  const curve = new Float32Array(n);
  const norm = Math.tanh(amount);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
};

export function createNoiseBank(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.6);

  const white = ctx.createBuffer(1, len, sr);
  const wd = white.getChannelData(0);
  for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;

  // Paul Kellet pink noise for warm gunshots, explosions, and blades
  const pink = ctx.createBuffer(1, len, sr);
  const pd = pink.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let maxP = 0.001;
  for (let i = 0; i < len; i++) {
    const w = wd[i];
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    pd[i] = v;
    if (Math.abs(v) > maxP) maxP = Math.abs(v);
  }
  for (let i = 0; i < len; i++) pd[i] /= maxP;

  // Dense electric crackle bursts for Tesla arcs, EMP, and debris
  const crackle = ctx.createBuffer(1, len, sr);
  const cd = crackle.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const r = Math.random();
    if (r < 0.065) {
      const s = (Math.random() * 2 - 1);
      cd[i] = s;
      // tiny 2-sample spark width so crackles survive bandpass filtering cleanly
      if (i + 1 < len) cd[i + 1] = s * -0.5;
    } else if (r < 0.2) {
      cd[i] = (Math.random() * 2 - 1) * 0.24;
    } else {
      cd[i] = 0;
    }
  }

  return { white, pink, crackle };
}

export function createMasterChain(ctx, gainValue = MASTER_GAIN) {
  const input = ctx.createGain();
  input.gain.value = 1;

  // Tight balanced game-audio polish: clean low-end (tame sub mud below 55Hz),
  // subtle presence boost around 3.2kHz for crisp transients & metallic bite,
  // gentle fizz rolloff above 9.5kHz.
  const subTight = ctx.createBiquadFilter();
  subTight.type = 'highpass';
  subTight.frequency.value = 48;
  subTight.Q.value = 0.7;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3200;
  presence.Q.value = 0.9;
  presence.gain.value = 3.2;

  const airTame = ctx.createBiquadFilter();
  airTame.type = 'highshelf';
  airTame.frequency.value = 9200;
  airTame.gain.value = -2.2;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -13;
  comp.knee.value = 10;
  comp.ratio.value = 4.0;
  comp.attack.value = 0.002;
  comp.release.value = 0.11;

  const master = ctx.createGain();
  master.gain.value = gainValue;

  input.connect(subTight);
  subTight.connect(presence);
  presence.connect(airTame);
  airTame.connect(comp);
  comp.connect(master);
  master.connect(ctx.destination);

  return { input, master };
}

function ensureAudio() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) {
    audioCtx = new AC();
    const chain = createMasterChain(audioCtx, muted ? 0 : MASTER_GAIN);
    busNode = chain.input;
    masterNode = chain.master;
    noiseBank = createNoiseBank(audioCtx);
    softClipCurve = makeSoftClipCurve(1.9);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  ensureAudio();
}

// ── Building blocks ───────────────────────────────────────────
function routePan(ctx, dest, pan = 0) {
  if (!pan || typeof ctx.createStereoPanner !== 'function') return dest;
  const p = ctx.createStereoPanner();
  p.pan.value = clamp(pan, -0.7, 0.7);
  p.connect(dest);
  return p;
}

function env(param, t, peak, attack, decay, floor = 0.0001) {
  param.setValueAtTime(floor, t);
  param.linearRampToValueAtTime(Math.max(floor, peak), t + attack);
  param.exponentialRampToValueAtTime(floor, t + attack + decay);
}

function osc(ctx, out, type, f0, f1, t, dur, gain, attack = 0.002) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(24, f0), t);
  if (f1 && f1 !== f0) {
    o.frequency.exponentialRampToValueAtTime(Math.max(24, f1), t + dur);
  }
  env(g.gain, t, gain, attack, Math.max(0.01, dur - attack));
  o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
  return o;
}

// Simple 2-op FM tone for sharp metallic steel, plasma, and sci-fi laser transients
function fmOsc(ctx, out, carrierType, f0, f1, modRatio, modDepth, t, dur, gain, attack = 0.001) {
  const car = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const g = ctx.createGain();
  car.type = carrierType;
  mod.type = 'sine';
  car.frequency.setValueAtTime(Math.max(30, f0), t);
  mod.frequency.setValueAtTime(Math.max(30, f0 * modRatio), t);
  if (f1 && f1 !== f0) {
    car.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    mod.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * modRatio), t + dur);
  }
  modGain.gain.setValueAtTime(modDepth, t);
  modGain.gain.exponentialRampToValueAtTime(Math.max(1, modDepth * 0.08), t + dur);
  env(g.gain, t, gain, attack, Math.max(0.01, dur - attack));
  mod.connect(modGain);
  modGain.connect(car.frequency);
  car.connect(g);
  g.connect(out);
  car.start(t);
  mod.start(t);
  car.stop(t + dur + 0.02);
  mod.stop(t + dur + 0.02);
}

function noiseBurst(ctx, out, buf, t, dur, gain, filterType, freq0, freq1, q = 1, attack = 0.001, offset = 0) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(40, freq0), t);
  if (freq1 && freq1 !== freq0) {
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t + dur);
  }
  const g = ctx.createGain();
  env(g.gain, t, gain, attack, Math.max(0.01, dur - attack));
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(t, Math.max(0, Math.min(offset, buf.duration - 0.05)), dur + 0.02);
  return src;
}

function driveOut(ctx, dest, curve, gain = 1) {
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  shaper.oversample = '2x';
  const g = ctx.createGain();
  g.gain.value = gain;
  shaper.connect(g);
  g.connect(dest);
  return shaper;
}

const DISC_SCALE = [587.33, 698.46, 783.99, 880.0, 1046.5, 1174.66]; // D5 F5 G5 A5 C6 D6

// Pure synthesis scheduler so the exact production graph can also be rendered
// inside OfflineAudioContext for verification and direct listening.
export function scheduleSound(ctx, dest, bank, curve, name, opts = {}, at = ctx.currentTime) {
  const t = at;
  const pan = opts.pan || 0;
  const j = opts.fixed ? 1 : rand(0.95, 1.05);
  const out = routePan(ctx, dest, pan);
  const nOff = opts.fixed ? 0.1 : rand(0, 0.7);

  switch (name) {
    // ── UI & lifecycle ────────────────────────────────────────
    case 'uiSelect':
      osc(ctx, out, 'triangle', 1080 * j, 740, t, 0.045, 0.24, 0.001);
      osc(ctx, out, 'sine', 1760 * j, 2093, t + 0.007, 0.045, 0.16, 0.001);
      noiseBurst(ctx, out, bank.white, t, 0.02, 0.18, 'bandpass', 3800, 2400, 1.8, 0.001, nOff);
      break;

    case 'fightStart': {
      // Crisp drawn broadsword shing + deep D-minor ominous swell
      const d = driveOut(ctx, out, curve, 0.78);
      osc(ctx, d, 'triangle', 146.83, 55, t, 0.58, 0.42, 0.008);
      osc(ctx, out, 'sawtooth', 73.42, 73.42, t, 0.68, 0.14, 0.04);
      osc(ctx, out, 'sawtooth', 110.0, 110.0, t, 0.68, 0.09, 0.05);
      noiseBurst(ctx, out, bank.pink, t, 0.4, 0.36, 'bandpass', 1400, 5600, 2.8, 0.025, nOff);
      fmOsc(ctx, out, 'sine', 1174.66, 1760, 2.71, 320, t + 0.02, 0.42, 0.18, 0.015);
      break;
    }

    case 'fightWin': {
      // Warm triumphant D-add9 bell arpeggio
      const notes = [293.66, 369.99, 440.0, 587.33, 659.25];
      notes.forEach((f, i) => {
        const nt = t + i * 0.085;
        osc(ctx, out, 'triangle', f, f, nt, 0.75, 0.22, 0.004);
        osc(ctx, out, 'sine', f * 2, f * 2, nt, 0.52, 0.11, 0.004);
      });
      osc(ctx, out, 'sine', 146.83, 146.83, t, 0.95, 0.22, 0.02);
      break;
    }

    case 'fightLose': {
      // Heavy descending steel bell in D minor
      const notes = [293.66, 220.0, 174.61, 146.83];
      notes.forEach((f, i) => {
        const nt = t + i * 0.15;
        fmOsc(ctx, out, 'triangle', f, f * 0.97, 2.0, 85, nt, 0.64, 0.22, 0.006);
      });
      osc(ctx, out, 'sine', 73.42, 55.0, t + 0.15, 0.92, 0.28, 0.03);
      break;
    }

    // ── Player weapons (tight, crisp, distinct silhouettes) ────
    case 'ak': {
      const d = driveOut(ctx, out, curve, 0.76);
      osc(ctx, d, 'triangle', 225 * j, 62, t, 0.075, 0.36, 0.001);
      noiseBurst(ctx, d, bank.pink, t, 0.088, 0.44, 'bandpass', 1850 * j, 780, 0.85, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.028, 0.34, 'bandpass', 3600 * j, 2200, 0.8, 0.001, nOff);
      osc(ctx, out, 'square', 840 * j, 290, t + 0.016, 0.018, 0.09, 0.001);
      break;
    }

    case 'uzi': {
      osc(ctx, out, 'triangle', 310 * j, 95, t, 0.048, 0.26, 0.001);
      noiseBurst(ctx, out, bank.pink, t, 0.052, 0.34, 'bandpass', 2600 * j, 1250, 1.0, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.02, 0.24, 'bandpass', 4200 * j, 2800, 0.8, 0.001, nOff);
      break;
    }

    case 'deagle': {
      const d = driveOut(ctx, out, curve, 0.86);
      osc(ctx, d, 'triangle', 195 * j, 46, t, 0.14, 0.46, 0.001);
      noiseBurst(ctx, d, bank.pink, t, 0.16, 0.5, 'bandpass', 1650 * j, 420, 0.6, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.04, 0.38, 'bandpass', 3200, 1500, 0.9, 0.001, nOff);
      fmOsc(ctx, out, 'triangle', 980 * j, 580, 2.4, 210, t + 0.008, 0.11, 0.14, 0.002);
      break;
    }

    case 'shotgun': {
      const d = driveOut(ctx, out, curve, 0.86);
      osc(ctx, d, 'sine', 155 * j, 42, t, 0.2, 0.48, 0.002);
      noiseBurst(ctx, d, bank.pink, t, 0.25, 0.55, 'lowpass', 3800 * j, 360, 0.65, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.055, 0.38, 'bandpass', 2400, 820, 0.85, 0.001, nOff);
      // unmistakable pump-action *ch-chck!*
      noiseBurst(ctx, out, bank.white, t + 0.21, 0.045, 0.24, 'bandpass', 2200, 1100, 2.0, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t + 0.275, 0.04, 0.28, 'bandpass', 3100, 1600, 2.2, 0.001, nOff + 0.18);
      break;
    }

    case 'sniper': {
      const d = driveOut(ctx, out, curve, 0.88);
      // Supersonic whip crack + cavernous boom + bright metallic bolt cycle
      noiseBurst(ctx, out, bank.white, t, 0.04, 0.48, 'bandpass', 4200, 1700, 0.7, 0.001, nOff);
      osc(ctx, d, 'triangle', 240 * j, 38, t, 0.3, 0.5, 0.002);
      noiseBurst(ctx, d, bank.pink, t, 0.46, 0.52, 'lowpass', 4800 * j, 320, 0.7, 0.001, nOff);
      fmOsc(ctx, out, 'sine', 1320 * j, 460, 1.8, 360, t, 0.16, 0.14, 0.001);
      noiseBurst(ctx, out, bank.white, t + 0.36, 0.032, 0.18, 'bandpass', 2800, 1400, 2.4, 0.002, nOff);
      osc(ctx, out, 'triangle', 580, 360, t + 0.39, 0.045, 0.12, 0.002);
      break;
    }

    case 'katana': {
      const combo = opts.combo || 1;
      const big = combo === 3;
      const f0 = combo === 2 ? 4200 : big ? 4800 : 1400;
      const f1 = combo === 2 ? 1100 : big ? 620 : 4800;
      const dur = big ? 0.25 : 0.15;
      noiseBurst(ctx, out, bank.white, t, dur, big ? 0.48 : 0.38, 'bandpass', f0 * j, f1, 2.2, 0.008, nOff);
      noiseBurst(ctx, out, bank.pink, t, dur, big ? 0.38 : 0.26, 'bandpass', f0 * 0.5, f1 * 0.6, 1.5, 0.01, nOff);
      osc(ctx, out, 'triangle', big ? 240 : 380 * j, big ? 76 : 160, t + 0.015, dur * 0.75, big ? 0.26 : 0.14, 0.006);
      fmOsc(ctx, out, 'sine', big ? 1760 : 2100 * j, big ? 1174.66 : 1560, 2.6, 220, t + 0.015, big ? 0.3 : 0.12, big ? 0.18 : 0.07, 0.004);
      break;
    }

    case 'crossbow': {
      // a taut string let go: a twang and a short dry thump
      fmOsc(ctx, out, 'triangle', 196 * j, 140, 3.1, 260, t, 0.22, 0.3, 0.002);
      noiseBurst(ctx, out, bank.white, t, 0.05, 0.3, 'bandpass', 1900 * j, 900, 1.4, 0.001, nOff);
      osc(ctx, out, 'sine', 120, 60, t, 0.08, 0.26, 0.002);
      break;
    }

    case 'flame': {
      // a soft roar of burning gas
      noiseBurst(ctx, out, bank.pink, t, 0.16, 0.24, 'lowpass', 900 * j, 520, 0.7, 0.02, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.1, 0.07, 'bandpass', 2600, 1800, 0.8, 0.02, nOff);
      break;
    }

    case 'grenadeLaunch': {
      // the hollow "thoonk" of a launcher tube
      osc(ctx, out, 'sine', 210 * j, 70, t, 0.16, 0.5, 0.002);
      noiseBurst(ctx, out, bank.pink, t, 0.09, 0.3, 'lowpass', 1400, 400, 0.9, 0.001, nOff);
      osc(ctx, out, 'triangle', 640, 420, t + 0.12, 0.05, 0.1, 0.003);
      break;
    }

    case 'rpg': {
      osc(ctx, out, 'triangle', 145 * j, 62, t, 0.2, 0.38, 0.005);
      noiseBurst(ctx, out, bank.pink, t, 0.44, 0.46, 'bandpass', 520, 2100, 1.2, 0.03, nOff);
      noiseBurst(ctx, out, bank.white, t + 0.03, 0.32, 0.22, 'bandpass', 2400, 900, 1.0, 0.03, nOff);
      break;
    }

    case 'blackhole': {
      // Gravity seed launch: eerie descending FM wobble + hollow air suction
      const d = driveOut(ctx, out, curve, 0.78);
      osc(ctx, d, 'sine', 260 * j, 58, t, 0.34, 0.38, 0.008);
      fmOsc(ctx, out, 'triangle', 260 * j, 96, 1.5, 180, t, 0.36, 0.24, 0.01);
      osc(ctx, out, 'sine', 265 * j, 100, t, 0.36, 0.16, 0.015);
      noiseBurst(ctx, out, bank.pink, t, 0.28, 0.32, 'bandpass', 2200, 320, 2.0, 0.012, nOff);
      break;
    }

    case 'blackholeOpen': {
      // Event horizon ignition: pulsing dark chord + sweeping inward air
      const dur = Math.min(5.8, opts.duration || 2.2);
      osc(ctx, out, 'sine', 82.41, 55.0, t, 0.55, 0.36, 0.03);
      osc(ctx, out, 'triangle', 110.0, 73.42, t, 0.55, 0.18, 0.04);
      // the long inward rush of a whole page going in, falling away underneath
      noiseBurst(ctx, out, bank.pink, t, dur * 0.85, 0.3, 'bandpass', 1400, 220, 2.2, 0.4, nOff);
      noiseBurst(ctx, out, bank.white, t, dur * 0.6, 0.1, 'bandpass', 3600, 700, 3.0, 0.3, nOff);
      osc(ctx, out, 'sine', 46, 31, t + 0.4, dur - 0.6, 0.3, 0.8);
      for (let i = 0; i < Math.floor(dur / 0.48); i++) {
        const pt = t + 0.32 + i * 0.48;
        if (pt < t + dur - 0.22) {
          osc(ctx, out, 'triangle', 73.42 + i * 11, 48, pt, 0.28, 0.16, 0.03);
        }
      }
      break;
    }

    case 'blackholeCollapse': {
      // Brief reverse inhale -> monumental implosion boom -> crystalline void shatter
      const d = driveOut(ctx, out, curve, 0.88);
      noiseBurst(ctx, out, bank.white, t, 0.075, 0.3, 'bandpass', 380, 3800, 2.2, 0.055, nOff);
      osc(ctx, d, 'sine', 180, 34, t + 0.06, 0.54, 0.54, 0.003);
      noiseBurst(ctx, d, bank.pink, t + 0.06, 0.56, 0.5, 'lowpass', 3200, 220, 0.75, 0.003, nOff);
      fmOsc(ctx, out, 'sine', 1568, 293.66, 2.2, 520, t + 0.065, 0.42, 0.22, 0.002);
      noiseBurst(ctx, out, bank.crackle, t + 0.07, 0.36, 0.36, 'bandpass', 2800, 1400, 1.0, 0.004, nOff);
      break;
    }

    case 'railgun': {
      const full = Boolean(opts.full);
      const d = driveOut(ctx, out, curve, 0.9);
      if (full) {
        // Jaw-dropping hyper-velocity electromagnetic rip!
        fmOsc(ctx, d, 'sawtooth', 1480, 74, 2.0, 920, t, 0.38, 0.42, 0.001);
        osc(ctx, d, 'sine', 240, 36, t, 0.46, 0.52, 0.002);
        osc(ctx, out, 'sine', 2637, 659.25, t, 0.36, 0.2, 0.001);
        noiseBurst(ctx, d, bank.white, t, 0.065, 0.48, 'bandpass', 3800, 1100, 0.75, 0.001, nOff);
        noiseBurst(ctx, d, bank.pink, t, 0.48, 0.46, 'lowpass', 5200, 280, 0.8, 0.002, nOff);
        noiseBurst(ctx, out, bank.crackle, t + 0.02, 0.34, 0.38, 'bandpass', 3200, 1600, 1.4, 0.002, nOff);
      } else {
        fmOsc(ctx, d, 'triangle', 920 * j, 160, 1.8, 360, t, 0.14, 0.32, 0.001);
        osc(ctx, out, 'sine', 1760 * j, 580, t, 0.1, 0.16, 0.001);
        noiseBurst(ctx, out, bank.white, t, 0.075, 0.3, 'bandpass', 3400, 1200, 1.1, 0.001, nOff);
      }
      break;
    }

    case 'tesla': {
      // Unmistakable snapping electric arc & buzzing harmonic zap
      fmOsc(ctx, out, 'sawtooth', 620 * j, 210, 3.1, 680, t, 0.095, 0.24, 0.001);
      noiseBurst(ctx, out, bank.crackle, t, 0.125, 0.58, 'bandpass', 3400 * j, 1600, 1.4, 0.001, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.055, 0.3, 'bandpass', 4600 * j, 2400, 1.8, 0.001, nOff);
      break;
    }

    case 'teslaOverload': {
      const d = driveOut(ctx, out, curve, 0.84);
      osc(ctx, d, 'sine', 260, 46, t, 0.38, 0.44, 0.003);
      fmOsc(ctx, out, 'sawtooth', 1240, 180, 2.7, 740, t, 0.28, 0.28, 0.002);
      noiseBurst(ctx, out, bank.crackle, t, 0.34, 0.65, 'bandpass', 3800, 1100, 1.2, 0.001, nOff);
      break;
    }

    case 'disc': {
      // Sleek sci-fi spinning quantum launch chirp
      fmOsc(ctx, out, 'triangle', 880 * j, 1760 * j, 1.5, 240, t, 0.1, 0.28, 0.002);
      osc(ctx, out, 'sine', 1318.5 * j, 698.46, t + 0.035, 0.12, 0.2, 0.003);
      noiseBurst(ctx, out, bank.white, t, 0.075, 0.22, 'bandpass', 3600, 5800, 2.6, 0.003, nOff);
      break;
    }

    case 'discBounce': {
      // Escalates brightly up the D-minor pentatonic scale as damage multiplies!
      const idx = clamp(opts.bounces || 1, 1, DISC_SCALE.length) - 1;
      const f = DISC_SCALE[idx];
      osc(ctx, out, 'sine', f, f * 1.03, t, 0.18, 0.32, 0.002);
      osc(ctx, out, 'triangle', f * 2, f * 1.98, t, 0.11, 0.15, 0.002);
      noiseBurst(ctx, out, bank.white, t, 0.025, 0.16, 'bandpass', 4200, 2600, 1.4, 0.001, nOff);
      break;
    }

    // ── Reload / swap / movement ──────────────────────────────
    case 'reloadStart': {
      if (opts.scifi) {
        noiseBurst(ctx, out, bank.white, t, 0.18, 0.24, 'bandpass', 3400, 780, 2.0, 0.012, nOff);
        osc(ctx, out, 'sine', 780, 320, t, 0.14, 0.15, 0.006);
      } else {
        osc(ctx, out, 'triangle', 580 * j, 260, t, 0.042, 0.24, 0.001);
        noiseBurst(ctx, out, bank.white, t + 0.012, 0.035, 0.24, 'bandpass', 2400, 1300, 1.8, 0.001, nOff);
      }
      break;
    }

    case 'reloadDone': {
      if (opts.scifi) {
        osc(ctx, out, 'sine', 587.33, 880, t, 0.12, 0.22, 0.004);
        osc(ctx, out, 'triangle', 1174.66, 1174.66, t + 0.055, 0.15, 0.16, 0.003);
      } else {
        noiseBurst(ctx, out, bank.white, t, 0.028, 0.24, 'bandpass', 2800, 1500, 2.0, 0.001, nOff);
        osc(ctx, out, 'triangle', 740 * j, 1120 * j, t + 0.04, 0.055, 0.22, 0.001);
      }
      break;
    }

    case 'swap':
      osc(ctx, out, 'triangle', 620 * j, 920 * j, t, 0.036, 0.18, 0.001);
      noiseBurst(ctx, out, bank.white, t, 0.022, 0.14, 'bandpass', 3000, 1800, 2.0, 0.001, nOff);
      break;

    case 'jump': {
      const air = Boolean(opts.air);
      osc(ctx, out, 'sine', air ? 320 : 220, air ? 620 : 440, t, 0.095, air ? 0.22 : 0.24, 0.004);
      noiseBurst(ctx, out, bank.white, t, 0.065, 0.16, 'bandpass', air ? 1600 : 950, air ? 3200 : 2000, 1.4, 0.004, nOff);
      break;
    }

    case 'land': {
      const heavy = Boolean(opts.heavy);
      osc(ctx, out, 'sine', heavy ? 125 : 155, 52, t, heavy ? 0.1 : 0.06, heavy ? 0.28 : 0.16, 0.002);
      noiseBurst(ctx, out, bank.pink, t, heavy ? 0.075 : 0.04, heavy ? 0.22 : 0.12, 'bandpass', 620, 260, 0.9, 0.002, nOff);
      break;
    }

    case 'dash':
      noiseBurst(ctx, out, bank.white, t, 0.14, 0.34, 'bandpass', 680, 2900, 1.4, 0.008, nOff);
      noiseBurst(ctx, out, bank.pink, t, 0.14, 0.28, 'bandpass', 420, 1600, 1.1, 0.008, nOff);
      osc(ctx, out, 'triangle', 380 * j, 140, t, 0.085, 0.18, 0.003);
      break;

    // ── Impacts, parry, explosion ─────────────────────────────
    case 'hitKnight': {
      const head = Boolean(opts.head);
      const heavy = Boolean(opts.heavy);
      osc(ctx, out, 'triangle', head ? 1568 * j : heavy ? 290 : 480 * j, head ? 1046 : 130, t, head ? 0.095 : 0.065, heavy ? 0.34 : 0.24, 0.001);
      noiseBurst(ctx, out, bank.white, t, 0.028, heavy ? 0.32 : 0.22, 'bandpass', head ? 3800 : 2200, 1200, 1.4, 0.001, nOff);
      if (head) {
        osc(ctx, out, 'sine', 2093 * j, 2349.32, t + 0.004, 0.12, 0.22, 0.001);
      }
      break;
    }

    case 'ricochet':
      osc(ctx, out, 'sine', rand(2200, 2900) * j, rand(1100, 1550), t, 0.11, 0.26, 0.001);
      noiseBurst(ctx, out, bank.white, t, 0.022, 0.2, 'bandpass', 4200, 2400, 1.2, 0.001, nOff);
      break;

    case 'parry': {
      // Sekiro-inspired luminous metallic bell clash!
      const d = driveOut(ctx, out, curve, 0.85);
      osc(ctx, d, 'triangle', 290, 82, t, 0.14, 0.38, 0.001);
      osc(ctx, out, 'sine', 1480, 1465, t, 0.62, 0.3, 0.001);
      osc(ctx, out, 'sine', 2295, 2265, t, 0.48, 0.22, 0.001);
      osc(ctx, out, 'sine', 3420, 3360, t, 0.32, 0.14, 0.001);
      noiseBurst(ctx, out, bank.white, t, 0.048, 0.38, 'bandpass', 3600, 1900, 1.3, 0.001, nOff);
      break;
    }

    case 'explosion': {
      const d = driveOut(ctx, out, curve, 0.88);
      osc(ctx, d, 'sine', 135 * j, 32, t, 0.5, 0.52, 0.003);
      noiseBurst(ctx, d, bank.pink, t, 0.6, 0.56, 'lowpass', 2800, 180, 0.65, 0.003, nOff);
      noiseBurst(ctx, out, bank.crackle, t + 0.03, 0.44, 0.34, 'bandpass', 2200, 720, 1.0, 0.004, nOff);
      break;
    }

    case 'hitPlayer': {
      const d = driveOut(ctx, out, curve, 0.84);
      osc(ctx, d, 'triangle', 190, 52, t, 0.2, 0.46, 0.002);
      noiseBurst(ctx, out, bank.pink, t, 0.17, 0.38, 'bandpass', 1200, 260, 0.8, 0.002, nOff);
      osc(ctx, out, 'sawtooth', 293.66, 146.83, t, 0.18, 0.16, 0.003);
      break;
    }

    // ── Knight moves & boss drama ─────────────────────────────
    case 'knightSwing':
      noiseBurst(ctx, out, bank.pink, t, 0.18, 0.42, 'bandpass', 1100 * j, 320, 1.6, 0.012, nOff);
      noiseBurst(ctx, out, bank.white, t, 0.12, 0.24, 'bandpass', 2600, 900, 2.0, 0.01, nOff);
      osc(ctx, out, 'triangle', 180 * j, 62, t, 0.14, 0.28, 0.006);
      break;

    case 'knightTelegraph':
      // Clearly audible sharp blade glint warning before Blink / Lance / Windup
      osc(ctx, out, 'sine', 1174.66 * j, 1760 * j, t, 0.13, 0.24, 0.004);
      osc(ctx, out, 'triangle', 2349.32, 2349.32, t + 0.012, 0.1, 0.12, 0.003);
      noiseBurst(ctx, out, bank.white, t, 0.035, 0.16, 'bandpass', 4200, 2800, 2.2, 0.002, nOff);
      break;

    case 'knightBlink':
      noiseBurst(ctx, out, bank.white, t, 0.16, 0.36, 'bandpass', 3200, 420, 2.2, 0.006, nOff);
      osc(ctx, out, 'sine', 290, 68, t, 0.15, 0.34, 0.003);
      fmOsc(ctx, out, 'sine', 160, 520, 2.0, 180, t + 0.045, 0.1, 0.2, 0.003);
      break;

    case 'knightLance':
      noiseBurst(ctx, out, bank.white, t, 0.24, 0.36, 'bandpass', 2800, 680, 1.8, 0.008, nOff);
      fmOsc(ctx, out, 'sawtooth', 440, 130, 1.5, 220, t, 0.22, 0.24, 0.004);
      osc(ctx, out, 'sine', 1318.5, 587.33, t, 0.18, 0.14, 0.004);
      break;

    case 'knightCounter':
      osc(ctx, out, 'sine', 880, 880, t, 0.32, 0.24, 0.004);
      osc(ctx, out, 'sine', 1318.51, 1318.51, t, 0.28, 0.16, 0.006);
      osc(ctx, out, 'triangle', 440, 659.25, t, 0.22, 0.15, 0.006);
      break;

    case 'knightWave':
      noiseBurst(ctx, out, bank.white, t, 0.22, 0.3, 'bandpass', 2200, 520, 2.0, 0.01, nOff);
      osc(ctx, out, 'triangle', 523.25 * j, 220, t, 0.2, 0.22, 0.008);
      break;

    case 'knightDagger':
      noiseBurst(ctx, out, bank.white, t, 0.07, 0.28, 'bandpass', 3800, 1700, 1.8, 0.002, nOff);
      osc(ctx, out, 'sine', 1760 * j, 820, t, 0.065, 0.16, 0.002);
      break;

    case 'knightQuake':
    case 'meteorImpact': {
      const mega = name === 'meteorImpact';
      const d = driveOut(ctx, out, curve, 0.88);
      osc(ctx, d, 'sine', mega ? 145 : 112, 34, t, mega ? 0.48 : 0.32, mega ? 0.5 : 0.4, 0.003);
      noiseBurst(ctx, d, bank.pink, t, mega ? 0.48 : 0.32, mega ? 0.5 : 0.38, 'lowpass', mega ? 1900 : 1200, 160, 0.7, 0.003, nOff);
      noiseBurst(ctx, out, bank.crackle, t + 0.02, mega ? 0.34 : 0.2, mega ? 0.34 : 0.18, 'bandpass', 1800, 680, 1.0, 0.003, nOff);
      break;
    }

    case 'knightRoar': {
      // Menacing boss phase horn chord: D2 + A2 + F3 detuned saws with bite + sub slam
      const d = driveOut(ctx, out, curve, 0.84);
      osc(ctx, d, 'sawtooth', 73.42, 70.0, t, 0.9, 0.18, 0.04);
      osc(ctx, d, 'sawtooth', 110.0, 104.5, t, 0.88, 0.15, 0.05);
      osc(ctx, d, 'sawtooth', 174.61, 166.0, t, 0.82, 0.11, 0.06);
      osc(ctx, d, 'sine', 120, 38, t, 0.58, 0.4, 0.005);
      noiseBurst(ctx, out, bank.pink, t, 0.7, 0.34, 'bandpass', 620, 2200, 1.6, 0.06, nOff);
      break;
    }

    case 'knightLevelUp':
      // Ominous two-note adaptation chime (A4 -> D5)
      osc(ctx, out, 'triangle', 440, 440, t, 0.15, 0.24, 0.004);
      osc(ctx, out, 'sine', 587.33, 587.33, t + 0.09, 0.25, 0.26, 0.005);
      osc(ctx, out, 'sine', 1174.66, 1174.66, t + 0.095, 0.18, 0.11, 0.004);
      break;

    default:
      break;
  }
}

// Minimum spacing per sound name so rapid overlaps never turn muddy
const COOLDOWNS = {
  ak: 45,
  flame: 95,
  uzi: 38,
  tesla: 75,
  hitKnight: 40,
  ricochet: 45,
  discBounce: 40,
  land: 90,
  jump: 60,
  knightDagger: 65,
  knightWave: 80,
};

export function playSfx(name, opts = {}) {
  if (muted) return;
  const ctx = ensureAudio();
  if (!ctx || !busNode || !noiseBank || ctx.state === 'suspended') return;
  const cd = COOLDOWNS[name] || 0;
  if (cd) {
    const nowMs = performance.now();
    if (nowMs - (lastPlayed.get(name) || 0) < cd) return;
    lastPlayed.set(name, nowMs);
  }
  try {
    scheduleSound(ctx, busNode, noiseBank, softClipCurve, name, opts);
  } catch {
    // ignore transient Web Audio errors
  }
}

// ── Continuous Railgun charge ramp (cleanly gated & cancellable) ──
export function updateChargeLoop(charge01, active) {
  if (!active || muted) {
    stopChargeLoop();
    return;
  }
  const ctx = ensureAudio();
  if (!ctx || !busNode) return;
  const t = ctx.currentTime;
  if (!chargeState) {
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o1.type = 'sawtooth';
    o2.type = 'triangle';
    f.type = 'lowpass';
    f.frequency.value = 600;
    f.Q.value = 3.2;
    g.gain.setValueAtTime(0.0001, t);
    o1.connect(f);
    o2.connect(f);
    f.connect(g);
    g.connect(busNode);
    o1.start(t);
    o2.start(t);
    chargeState = { o1, o2, f, g };
  }
  const c = clamp(charge01, 0, 1);
  chargeState.o1.frequency.setTargetAtTime(160 + c * 560, t, 0.025);
  chargeState.o2.frequency.setTargetAtTime(320 + c * 1120, t, 0.025);
  chargeState.f.frequency.setTargetAtTime(620 + c * 3200, t, 0.025);
  chargeState.g.gain.setTargetAtTime(0.07 + c * 0.16, t, 0.025);
}

export function stopChargeLoop() {
  if (!chargeState || !audioCtx) return;
  const { o1, o2, g } = chargeState;
  chargeState = null;
  const t = audioCtx.currentTime;
  try {
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0.0001, t, 0.015);
    o1.stop(t + 0.07);
    o2.stop(t + 0.07);
  } catch {
    // ignore already stopped
  }
}

export function stopAllLoops() {
  stopChargeLoop();
}
