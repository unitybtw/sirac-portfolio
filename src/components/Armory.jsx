import { useEffect, useRef, useState } from 'react';
import { WEAPONS, WEAPON } from '../game/weapons';
import { KNIGHT_MAX, PHASE_AT, PLAYER_MAX, controls, fight, forgetKnight, selectWeapon, startFight, stopFight, useFight } from '../game/fightStore';
import { MAX_LEVEL, levelOf } from '../game/knightMemory';
import { repairSite } from '../game/damage';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// what the knight learned from earlier fights, in one sentence
function lessonText(lesson, tr) {
  const gun = WEAPON[lesson]?.name[tr ? 'tr' : 'en'];
  switch (lesson) {
    case 'first': return tr ? 'İlk karşılaşma. Şövalye nasıl dövüştüğünü izliyor.' : 'First meeting. The knight is watching how you fight.';
    case 'jumps': return tr ? 'Çok zıplıyorsun; yukarı kesmeyi öğrendi.' : 'You jump a lot; he learned to cut upward.';
    case 'range': return tr ? 'Uzaktan dövüşüyorsun; hançer fırlatıyor.' : 'You keep your distance; he throws daggers.';
    case 'ak':
    case 'uzi':
    case 'deagle': return tr ? `${gun} ateşine karşı kalkanını erken kaldırıp üstüne atılıyor.` : `Against your ${gun} he raises his shield early and charges.`;
    case 'shotgun': return tr ? 'Pompalından uzak durup hançer fırlatıyor.' : 'He keeps away from your shotgun and throws daggers.';
    case 'sniper': return tr ? 'Lazerini görünce yuvarlanıp kaçıyor.' : 'He rolls away when your laser finds him.';
    case 'rpg': return tr ? 'Roketlerinden yuvarlanarak kaçıyor.' : 'He rolls clear of your rockets.';
    case 'parry': return tr ? 'Savuşturmalarına karşı çalım atıyor.' : 'He feints against your parries.';
    default: return tr ? 'Seni hatırlıyor; daha hızlı karar veriyor, nereye gideceğini kestiriyor.' : 'He remembers you: he decides faster and reads where you are going.';
  }
}

const PHASES = {
  tr: ['Kılıç ve kalkan', 'Öfke', 'Son direniş'],
  en: ['Sword and shield', 'Rage', 'Last stand'],
};

// every weapon drawn at the same pixel size, on the same baseline, so their lengths compare
const RACK_W = Math.max(...WEAPONS.map((w) => w.size[0])) + 2;
const RACK_H = Math.max(...WEAPONS.map((w) => w.size[1])) + 1;

function WeaponArt({ weapon }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = RACK_W;
    c.height = RACK_H;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, RACK_W, RACK_H);
    ctx.fillStyle = '#fff';
    const ox = 1;
    const oy = RACK_H - weapon.size[1];
    for (const [x, y] of weapon.cells) ctx.fillRect(ox + x, oy + y, 1, 1);
  }, [weapon]);
  return <canvas ref={ref} className="rack-art" aria-hidden="true" />;
}

// The end of the page: a weapon rack on the last line. Taking one starts the fight.
export function Armory({ tr }) {
  const [hidden] = useState(reducedMotion);
  const { phase, weapon, memory } = useFight();
  if (hidden) return null;
  const met = memory?.fights || 0;
  const busy = phase === 'intro' || phase === 'fighting';
  const lang = tr ? 'tr' : 'en';
  const chosen = WEAPON[weapon];

  return (
    <div className="armory">
      <h2 className="armory-label">{tr ? 'Son' : 'The end'}</h2>
      <div className="armory-body">
        <p className="armory-title">
          {tr ? 'Şövalye seni buraya kadar takip etti.' : 'The knight followed you all the way here.'}
        </p>
        <p className="armory-text">
          {tr
            ? 'Raftan bir silah seç ve sayfanın çizgilerinde koşan bir askere dönüş. A ve D ile yürü, W ya da boşlukla zıpla (havada bir kez daha), S ile aşağı in, Shift ile atıl. Fareyle nişan al, basılı tutarak saldır, R ile şarjör değiştir. Dövüşte 1–7 tuşları, Q ve E ya da fare tekerleği silah değiştirir. Iskalanan her atış sayfayı deler; dövüşten sonra siteyi onarabilirsin.'
            : 'Pick a weapon from the rack and become a soldier running on the page’s lines. Move with A and D, jump with W or Space (once more in the air), drop down with S, dash with Shift. Aim with the mouse, hold to attack, press R to reload. In the fight, keys 1–7, Q and E or the mouse wheel switch weapons. Every missed shot holes the page; you can repair the site afterwards.'}
        </p>
      </div>
      <ul className="rack" aria-label={tr ? 'Silah rafı' : 'Weapon rack'}>
        {WEAPONS.map((w, i) => (
          <li key={w.id}>
            <button
              type="button"
              className="rack-item"
              aria-pressed={w.id === weapon}
              onClick={() => (busy ? null : selectWeapon(w.id))}
            >
              <WeaponArt weapon={w} />
              <span className="rack-name"><span className="rack-key">{i + 1}</span>{w.name[lang]}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rack-choice">
        <p className="rack-note" aria-live="polite">
          <b>{chosen.name[lang]}.</b> {chosen.note[lang]}
        </p>
        <button type="button" className="submit armory-take" onClick={startFight} disabled={busy}>
          {busy
            ? (tr ? 'Dövüş sürüyor' : 'Fight in progress')
            : (tr ? `${chosen.name.tr} ile dövüş` : `Fight with the ${chosen.name.en}`)}
        </button>
      </div>
      {met > 0 && (
        <p className="rack-memory">
          {tr
            ? `Şövalye seninle ${met} kez dövüştü ve her seferinde öğreniyor: seviye ${levelOf(memory)}/${MAX_LEVEL}. Sen ${memory.playerWins}, o ${memory.knightWins} kazandı.`
            : `The knight has fought you ${met} ${met === 1 ? 'time' : 'times'} and learns every time: level ${levelOf(memory)}/${MAX_LEVEL}. You won ${memory.playerWins}, he won ${memory.knightWins}.`}{' '}
          <button type="button" className="link" onClick={forgetKnight} disabled={busy}>
            {tr ? 'Hafızasını sil' : 'Wipe his memory'}
          </button>
        </p>
      )}
    </div>
  );
}

function Pips({ value, max, label }) {
  return (
    <span className="hud-pips" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < value ? '' : 'is-empty'} />)}
    </span>
  );
}

// The knight's health, with a notch where each new phase begins.
function Meter({ value, max, label }) {
  return (
    <span className="hud-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <i style={{ inlineSize: `${(value / max) * 100}%` }} />
      {PHASE_AT.slice(1).map((at) => <b key={at} style={{ insetInlineStart: `${(at / max) * 100}%` }} />)}
    </span>
  );
}

// Held buttons for touch screens; the fire button aims at the knight by itself.
function Pad({ tr }) {
  const hold = (key) => ({
    onPointerDown: (e) => { e.preventDefault(); controls[key] = true; },
    onPointerUp: () => { controls[key] = false; },
    onPointerLeave: () => { controls[key] = false; },
    onPointerCancel: () => { controls[key] = false; },
  });
  const tap = (key) => ({ onPointerDown: (e) => { e.preventDefault(); controls[key] = true; } });
  useEffect(() => () => {
    controls.left = false;
    controls.right = false;
    controls.fire = false;
  }, []);
  return (
    <div className="fight-pad" aria-hidden="true">
      <div className="pad-move">
        <button type="button" {...hold('left')}>◀</button>
        <button type="button" {...hold('right')}>▶</button>
      </div>
      <div className="pad-act">
        <button type="button" {...tap('dash')}>{tr ? 'Atıl' : 'Dash'}</button>
        <button type="button" {...tap('swap')}>{tr ? 'Silah' : 'Weapon'}</button>
        <button type="button" {...tap('jump')}>{tr ? 'Zıpla' : 'Jump'}</button>
        <button type="button" className="is-fire" {...hold('fire')}>{tr ? 'Ateş' : 'Fire'}</button>
      </div>
    </div>
  );
}

// Fixed panel while fighting, and afterwards until the page is repaired.
export function FightHud({ tr }) {
  const { phase, knightHp, knightPhase, playerHp, shots, hits, ammo, reloading, damaged, weapon, knightLevel, lesson } = useFight();
  const lang = tr ? 'tr' : 'en';
  const held = WEAPON[weapon];
  if (phase === 'idle' && !damaged) return null;

  const repairBtn = (
    <button type="button" className="link" onClick={repairSite}>{tr ? 'Siteyi onar' : 'Repair the site'}</button>
  );
  const againBtn = (
    <button type="button" className="link" onClick={startFight}>{tr ? 'Tekrar dövüş' : 'Fight again'}</button>
  );
  const accuracy = shots ? Math.round((hits / shots) * 100) : 0;
  const phaseName = (tr ? PHASES.tr : PHASES.en)[knightPhase - 1];

  let message = null;
  let actions = null;
  const live = phase === 'intro' || phase === 'fighting';
  if (live) {
    message = phase === 'intro'
      ? (tr ? 'Şövalye geliyor.' : 'The knight is coming.')
      : (tr ? 'A/D yürü, W zıpla, Shift atıl, tıkla saldır, 1–7 silah, R şarjör, Esc bırak.' : 'A/D move, W jump, Shift dash, click to attack, 1–7 weapons, R reload, Esc to stop.');
    actions = <button type="button" className="link" onClick={stopFight}>{tr ? 'Bırak' : 'Stop'}</button>;
  } else if (phase === 'won') {
    message = tr
      ? `Şövalye düştü. ${shots} mermide ${hits} isabet, %${accuracy}.`
      : `The knight is down. ${hits} hits from ${shots} rounds, ${accuracy}%.`;
    actions = <>{repairBtn}{againBtn}</>;
  } else if (phase === 'lost') {
    message = tr ? `Şövalye kazandı. ${phaseName} fazına kadar geldin.` : `The knight won. You reached ${phaseName.toLowerCase()}.`;
    actions = <>{againBtn}{repairBtn}</>;
  } else {
    message = tr ? 'Site hasar aldı.' : 'The site took damage.';
    actions = repairBtn;
  }

  return (
    <>
      <div className="fight-hud" role="region" aria-label={tr ? 'Dövüş' : 'Fight'}>
        {phase !== 'idle' && (
          <>
            <div className="hud-row">
              <span>{tr ? 'Şövalye' : 'Knight'}</span>
              <Meter value={knightHp} max={KNIGHT_MAX} label={tr ? 'Şövalyenin canı' : 'Knight health'} />
            </div>
            <p className="hud-phase" key={knightPhase}>
              {tr ? `Faz ${knightPhase}: ${phaseName}` : `Phase ${knightPhase}: ${phaseName}`}
            </p>
            <p className="hud-lesson">
              {tr ? `Seviye ${knightLevel}/${MAX_LEVEL}. ` : `Level ${knightLevel}/${MAX_LEVEL}. `}{lessonText(lesson, tr)}
            </p>
            <div className="hud-row">
              <span>{tr ? 'Sen' : 'You'}</span>
              <Pips value={playerHp} max={PLAYER_MAX} label={tr ? 'Senin canın' : 'Your health'} />
            </div>
            <div className="hud-row">
              <span>{tr ? 'Silah' : 'Weapon'}</span>
              <span className="hud-ammo">
                <b>{held.name[lang]}</b>{' '}
                {!held.mag ? null : reloading ? (tr ? 'dolduruluyor…' : 'reloading…') : <>{ammo} / {held.mag}</>}
              </span>
            </div>
            <div className="hud-slots" role="group" aria-label={tr ? 'Silah değiştir' : 'Switch weapon'}>
              {WEAPONS.map((w, i) => (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={w.id === weapon}
                  aria-label={w.name[lang]}
                  title={w.name[lang]}
                  onClick={() => { if (fight.get().phase === 'fighting' || fight.get().phase === 'intro') controls.pick = w.id; else selectWeapon(w.id); }}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </>
        )}
        <p className="hud-msg" aria-live="polite">{message}</p>
        <div className="hud-actions">{actions}</div>
      </div>
      {live && <Pad tr={tr} />}
    </>
  );
}
