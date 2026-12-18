// What the knight remembers between fights, kept in this browser only.
// After every fight he folds in how you played: which weapons you held,
// how far away you fought, how much you jumped and dashed, how often you
// parried. The more fights, the higher his level and the better he counters.

const KEY = 'knight-memory-v1';
export const MAX_LEVEL = 6;

const blank = () => ({
  fights: 0,
  playerWins: 0,
  knightWins: 0,
  weapons: {}, // seconds held, fading with every fight
  range: 300, // typical distance in px
  jumps: 10, // per minute
  dashes: 6, // per minute
  parries: 0, // per fight
});

export function loadMemory() {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return blank();
    return { ...blank(), ...JSON.parse(raw) };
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
  } catch {
    // nothing to forget
  }
  return blank();
}

export const levelOf = (memory) => Math.min(MAX_LEVEL, memory.fights);

export function favouriteWeapon(memory) {
  let best = null;
  let most = 0;
  for (const [id, sec] of Object.entries(memory.weapons)) {
    if (sec > most) {
      most = sec;
      best = id;
    }
  }
  return most > 4 ? best : null;
}

// session: { seconds, weapons: {id: seconds}, rangeSum, rangeN, jumps, dashes, parries }, result: 'won' | 'lost' | 'left'
export function learn(memory, session, result) {
  if (session.seconds < 8) return memory; // too short to say anything
  const mix = (old, now, a = 0.5) => old * (1 - a) + now * a;
  const minutes = session.seconds / 60;
  const weapons = {};
  for (const [id, sec] of Object.entries(memory.weapons)) weapons[id] = sec * 0.5;
  for (const [id, sec] of Object.entries(session.weapons)) weapons[id] = (weapons[id] || 0) + sec;
  const next = {
    ...memory,
    fights: memory.fights + 1,
    playerWins: memory.playerWins + (result === 'won' ? 1 : 0),
    knightWins: memory.knightWins + (result === 'lost' ? 1 : 0),
    weapons,
    range: session.rangeN ? mix(memory.range, session.rangeSum / session.rangeN) : memory.range,
    jumps: mix(memory.jumps, session.jumps / minutes),
    dashes: mix(memory.dashes, session.dashes / minutes),
    parries: mix(memory.parries, session.parries),
  };
  save(next);
  return next;
}
