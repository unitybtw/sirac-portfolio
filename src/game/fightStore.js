import { useSyncExternalStore } from 'react';
import { WEAPON, fullMags } from './weapons';
import { loadMemory, forgetMemory as wipe } from './knightMemory';

// Shared state for the knight fight: the game loop writes it,
// the footer armory and the HUD read it.

export const KNIGHT_MAX = 150;
export const PLAYER_MAX = 7;

// The knight fights in three phases, entered at these health values.
export const PHASE_AT = [KNIGHT_MAX, 100, 50];
export const phaseFor = (hp) => (hp > PHASE_AT[1] ? 1 : hp > PHASE_AT[2] ? 2 : 3);

let state = {
  phase: 'idle', // idle | intro | fighting | won | lost
  knightHp: KNIGHT_MAX,
  knightPhase: 1,
  playerHp: PLAYER_MAX,
  shots: 0,
  hits: 0,
  weapon: 'ak', // chosen at the weapon rack, switched with 1-7 in a fight
  mags: fullMags(), // rounds left in each weapon
  ammo: WEAPON.ak.mag, // rounds left in the one in hand
  reloading: false,
  damaged: false,
  memory: typeof window === 'undefined' ? null : loadMemory(), // what the knight remembers of you
  knightLevel: 0, // this fight's level, from that memory
  lesson: null, // what he learned to counter, shown in the HUD
  nextSkill: null, // the move he learns at his next level
};
const listeners = new Set();

export const fight = {
  get: () => state,
  set(patch) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

// On-screen controls for touch screens write here; the game loop reads it
// alongside the keyboard. Not React state: it changes every frame.
export const controls = { left: false, right: false, fire: false, jump: false, dash: false, swap: false, pick: null };

// Fight mode is desktop-only (mouse + keyboard); mobile keeps the calm roaming knight.
export const MOBILE_FIGHT_QUERY = '(max-width: 768px), (pointer: coarse)';
export const isFightDisabledOnDevice = () => (
  typeof window !== 'undefined' && window.matchMedia(MOBILE_FIGHT_QUERY).matches
);

export function startFight() {
  if (isFightDisabledOnDevice()) return;
  fight.set({
    phase: 'intro',
    knightHp: KNIGHT_MAX,
    knightPhase: 1,
    playerHp: PLAYER_MAX,
    shots: 0,
    hits: 0,
    mags: fullMags(),
    ammo: WEAPON[state.weapon].mag,
    reloading: false,
  });
}

// Put one weapon away and take another; each keeps what is left in its magazine.
export function selectWeapon(id) {
  if (!WEAPON[id] || id === state.weapon) return;
  const mags = { ...state.mags, [state.weapon]: state.ammo };
  fight.set({ weapon: id, mags, ammo: mags[id], reloading: false });
}

export function forgetKnight() {
  fight.set({ memory: wipe() });
}

export function stopFight() {
  fight.set({ phase: 'idle' });
}

export function useFight() {
  return useSyncExternalStore(fight.subscribe, fight.get, fight.get);
}
