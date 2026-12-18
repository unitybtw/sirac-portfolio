// What the knight remembers between fights, kept in this browser only.
// He learns rapidly — both mid-fight and across fights — tracking weapon
// preferences, combat distance, jumping, dashing, parrying, reloads, and
// exotic weapon habits (black holes, railgun charges, lightning, ricochets).

const KEY = 'knight-memory-v2';
export const MAX_LEVEL = 10;

const blank = () => ({
  fights: 0,
  xp: 0, // faster leveling: +2..3 per fight + live mid-fight adaptation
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
    if (!merged.xp && merged.fights) merged.xp = merged.fights * 2;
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
  const raw = memory.xp ?? (memory.fights || 0) * 2;
  return Math.min(MAX_LEVEL, Math.floor(raw));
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
// so the knight actively learns and adapts *during* a single fight.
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
  // Gains up to +3 live adaptation levels during a single fight
  const liveXpBonus = Math.min(3, Math.floor(session.seconds / 7) + (session.hitsTaken >= 20 ? 1 : 0));
  return {
    ...base,
    xp: Math.min(MAX_LEVEL, (base.xp || base.fights * 2) + liveXpBonus),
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
  if (!session || session.seconds < 3) return memory; // learns even from brief skirmishes
  const mix = (old, now, a = 0.65) => old * (1 - a) + now * a;
  const minutes = Math.max(session.seconds / 60, 0.08);
  const weapons = {};
  for (const [id, sec] of Object.entries(memory.weapons || {})) weapons[id] = sec * 0.45;
  for (const [id, sec] of Object.entries(session.weapons || {})) weapons[id] = (weapons[id] || 0) + sec;
  // Fast XP gain: +2 per fight, +3 if the player won or fought > 25s
  const xpGain = result === 'won' ? 3 : session.seconds > 20 ? 2.5 : 2;
  const next = {
    ...memory,
    fights: (memory.fights || 0) + 1,
    xp: Math.min(MAX_LEVEL, (memory.xp || (memory.fights || 0) * 2) + xpGain),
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
