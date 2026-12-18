// What the knight remembers between fights, kept in this browser only.
// He climbs one level at a time: a fight you win teaches him a full level,
// a fight he wins only half of one. Each level unlocks one new move (SKILLS),
// so the fight gets harder step by step instead of all at once. Within a
// fight he still adapts his tactics to your weapon, but his level stays put.

const KEY = 'knight-memory-v2';
export const MAX_LEVEL = 10;

// Which move he learns at which level. Level 0 is the plain knight: cuts,
// lunges, and the phase 2/3 slam, waves, spin and daggers.
export const SKILLS = [
  { level: 1, id: 'roll', tr: 'Yuvarlanma', en: 'Roll' },
  { level: 2, id: 'bash', tr: 'Kalkan darbesi', en: 'Shield bash' },
  { level: 3, id: 'rise', tr: 'Yukarı kesiş', en: 'Rising cut' },
  { level: 4, id: 'cross', tr: 'Çapraz dalga', en: 'Cross wave' },
  { level: 5, id: 'counter', tr: 'Karşı duruş', en: 'Counter stance' },
  { level: 6, id: 'blink', tr: 'Gölge ışınlanma', en: 'Shadow blink' },
  { level: 7, id: 'feint', tr: 'Çalım', en: 'Feint' },
  { level: 8, id: 'lance', tr: 'Boşluk mızrağı', en: 'Void lance' },
  { level: 9, id: 'meteor', tr: 'Meteor dalışı', en: 'Meteor dive' },
  { level: 10, id: 'rain', tr: 'Kılıç yağmuru', en: 'Sword rain' },
];
export const skillsAt = (level) => new Set(SKILLS.filter((k) => k.level <= level).map((k) => k.id));
export const nextSkill = (level) => SKILLS.find((k) => k.level > level) || null;

// XP a finished fight is worth: winning teaches him most
const XP = { won: 1, lost: 0.5, idle: 0.25 };

const blank = () => ({
  curve: 2,
  fights: 0,
  xp: 0,
  playerWins: 0,
  knightWins: 0,
  weapons: {}, // seconds held, fading smoothly across fights
  range: 300, // typical distance in px
  jumps: 10, // per minute
  dashes: 6, // per minute
  parries: 0, // per fight
  reloads: 0, // per minute
  airRatio: 0.15, // fraction of time spent airborne
});

export function loadMemory() {
  try {
    const raw = window.localStorage.getItem(KEY) || window.localStorage.getItem('knight-memory-v1');
    if (!raw) return blank();
    const parsed = JSON.parse(raw);
    const merged = { ...blank(), ...parsed };
    // memories from the old, steep curve are re-scored on the gentle one
    if (parsed.curve !== 2) {
      const quits = Math.max(0, (merged.fights || 0) - (merged.playerWins || 0) - (merged.knightWins || 0));
      merged.xp = Math.min(MAX_LEVEL, (merged.playerWins || 0) * XP.won + (merged.knightWins || 0) * XP.lost + quits * XP.idle);
      merged.curve = 2;
    }
    return merged;
  } catch {
    return blank();
  }
}

function save(memory) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // private mode or storage blocked: he simply forgets
  }
}

export function forgetMemory() {
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem('knight-memory-v1');
  } catch {
    // nothing to forget
  }
  return blank();
}

export const levelOf = (memory) => {
  if (!memory) return 0;
  return Math.min(MAX_LEVEL, Math.floor((memory.xp || 0) + 1e-6));
};

export function favouriteWeapon(memory, minSec = 2.5) {
  let best = null;
  let most = 0;
  for (const [id, sec] of Object.entries(memory?.weapons || {})) {
    if (sec > most) {
      most = sec;
      best = id;
    }
  }
  return most >= minSec ? best : null;
}

// Blend live mid-fight session telemetry with stored memory without mutating storage,
// so the knight adapts his tactics *during* a fight. His level does not change here.
export function adaptLive(memory, session) {
  const base = memory || blank();
  if (!session || session.seconds < 2.5) return base;
  const minutes = Math.max(session.seconds / 60, 0.08);
  const weight = Math.min(0.75, session.seconds / 14);
  const mix = (old, now) => old * (1 - weight) + now * weight;
  const weapons = { ...base.weapons };
  for (const [id, sec] of Object.entries(session.weapons || {})) {
    weapons[id] = (weapons[id] || 0) * 0.45 + sec * 1.4;
  }
  return {
    ...base,
    weapons,
    range: session.rangeN ? mix(base.range, session.rangeSum / session.rangeN) : base.range,
    jumps: mix(base.jumps, session.jumps / minutes),
    dashes: mix(base.dashes, session.dashes / minutes),
    parries: Math.max(base.parries, session.parries),
    reloads: mix(base.reloads || 0, (session.reloads || 0) / minutes),
    airRatio: session.rangeN ? mix(base.airRatio || 0.15, (session.airFrames || 0) / Math.max(1, session.totalFrames || 1)) : (base.airRatio || 0.15),
  };
}

// session: { seconds, weapons, rangeSum, rangeN, jumps, dashes, parries, reloads, airFrames, totalFrames }
export function learn(memory, session, result) {
  if (!session || session.seconds < 8) return memory; // a few seconds teach him nothing
  const mix = (old, now, a = 0.65) => old * (1 - a) + now * a;
  const minutes = Math.max(session.seconds / 60, 0.08);
  const weapons = {};
  for (const [id, sec] of Object.entries(memory.weapons || {})) weapons[id] = sec * 0.45;
  for (const [id, sec] of Object.entries(session.weapons || {})) weapons[id] = (weapons[id] || 0) + sec;
  const xpGain = result === 'idle' && session.seconds < 20 ? 0 : XP[result] ?? 0;
  const next = {
    ...memory,
    curve: 2,
    fights: (memory.fights || 0) + 1,
    xp: Math.min(MAX_LEVEL, (memory.xp || 0) + xpGain),
    playerWins: (memory.playerWins || 0) + (result === 'won' ? 1 : 0),
    knightWins: (memory.knightWins || 0) + (result === 'lost' ? 1 : 0),
    weapons,
    range: session.rangeN ? mix(memory.range, session.rangeSum / session.rangeN) : memory.range,
    jumps: mix(memory.jumps, session.jumps / minutes),
    dashes: mix(memory.dashes, session.dashes / minutes),
    parries: mix(memory.parries, session.parries),
    reloads: mix(memory.reloads || 0, (session.reloads || 0) / minutes),
    airRatio: session.totalFrames ? mix(memory.airRatio || 0.15, (session.airFrames || 0) / session.totalFrames) : (memory.airRatio || 0.15),
  };
  save(next);
  return next;
}
