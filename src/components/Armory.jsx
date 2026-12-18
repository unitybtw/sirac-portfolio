import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { WEAPONS, WEAPON } from '../game/weapons';
import { KNIGHT_MAX, PHASE_AT, PLAYER_MAX, MOBILE_FIGHT_QUERY, controls, fight, forgetKnight, isFightDisabledOnDevice, selectWeapon, startFight, stopFight, useFight } from '../game/fightStore';
import { MAX_LEVEL, levelOf, nextSkill } from '../game/knightMemory';
import { repairSite } from '../game/damage';
import { unlockAudio, playSfx, toggleMute, useFightMute } from '../game/fightAudio';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useMobileDevice() {
  const [mobile, setMobile] = useState(isFightDisabledOnDevice);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_FIGHT_QUERY);
    const sync = () => {
      setMobile(mq.matches);
      if (mq.matches && fight.get().phase !== 'idle') stopFight();
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return mobile;
}

// what the knight learned from earlier fights (or mid-fight), in one sentence
function lessonText(lesson, tr) {
  const gun = WEAPON[lesson]?.name[tr ? 'tr' : 'en'];
  switch (lesson) {
    case 'first': return tr ? 'Seni anlık analiz ediyor — birkaç saniye içinde alışkanlıklarına uyum sağlayacak.' : 'Analyzing you live — he adapts to your habits within seconds.';
    case 'jumps': return tr ? 'Havada çok kalıyorsun; yükselen kesme ve meteor dalışıyla seni avlıyor.' : 'You live in the air; he hunts you with rising cuts and meteor dives.';
    case 'range': return tr ? 'Uzaktan savaşıyorsun; gölge ışınlanması ve hançer yağmuruyla mesafeyi kapatıyor.' : 'You fight at range; he closes gaps with shadow-blinks and dagger fans.';
    case 'ak':
    case 'uzi':
    case 'deagle': return tr ? `${gun} ateşini çözdü — yansıtma kalkanıyla mermilerini sana geri gönderiyor.` : `Solved your ${gun} — raising a deflect stance to bounce bolts back at you.`;
    case 'minigun': return tr ? 'Minigun dönmeye başlamadan üstüne atılıyor.' : 'He charges before your minigun spins up.';
    case 'crossbow': return tr ? 'Okunun düşüşünü okuyor; yuvarlanıp altından geçiyor.' : 'He reads your bolt drop and rolls under it.';
    case 'flamer': return tr ? 'Alevin menzilini öğrendi; uzak durup hançer atıyor.' : 'He learned your flame range; he keeps away and throws daggers.';
    case 'launcher': return tr ? 'Bombaları görünce yuvarlanıp kaçıyor.' : 'He rolls clear of your grenades.';
    case 'shotgun': return tr ? 'Pompalından uzaklaşıp delici mızrak hamlesi ve hançerle karşılık veriyor.' : 'Keeps out of shotgun reach and counters with piercing lances and daggers.';
    case 'sniper': return tr ? 'Lazerini okudu — atış anında arkana gölge ışınlanması atıyor.' : 'Reads your laser — shadow-blinking behind you the moment you line up.';
    case 'rpg': return tr ? 'Roketlerini yuvarlanarak atlatıp arkana ışınlanıyor.' : 'Rolls clear of your rockets and blinks behind you.';
    case 'blackhole': return tr ? 'Kara delik çekimini çözdü — girdap açılır açılmaz arkana ışınlanıp kaçıyor.' : 'Solved your black hole — shadow-blinking clear the instant a vortex opens.';
    case 'railgun': return tr ? 'Raylı tüfek şarjını izliyor — ışın çıkmadan hemen önce yuvarlanıyor.' : 'Watches your railgun charge — rolling or blinking right before release.';
    case 'tesla': return tr ? 'Yıldırım menzilini ezberledi — çapraz enerji dalgalarıyla seni uzakta tutuyor.' : 'Learned your lightning range — zoning you with diagonal X-waves.';
    case 'disc': return tr ? 'Seken diskleri fark etti — üzerinden atlayıp delici hamleyle bastırıyor.' : 'Tracks ricochet discs — leaping over bounces and pressuring with lances.';
    case 'reload': return tr ? 'Şarjör değiştirmeni yakalıyor — boş anında üstüne ışınlanıyor.' : 'Reads your reloads — punishing every empty magazine with a blink-slash.';
    case 'parry': return tr ? 'Savuşturmalarına karşı çift çalım ve kalkan darbesi kullanıyor.' : 'Feints against your parries and mixes in unparryable shield bashes.';
    default: return tr ? 'Seni hızla çözüyor; nereye gideceğini öngörüp farklı saldırıları zincirliyor.' : 'Reading you fast; predicting your movement and chaining mixed attacks.';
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
  const [noMotion] = useState(reducedMotion);
  const mobile = useMobileDevice();
  const muted = useFightMute();
  const { phase, weapon, memory } = useFight();
  if (noMotion || mobile) return null;
  const met = memory?.fights || 0;
  const lvl = levelOf(memory);
  const next = nextSkill(lvl);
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
            ? 'Raftan bir silah seç ve sayfanın çizgilerinde, sitenin her yerinde şövalyeyle dövüş. A ve D ile yürü, W ya da boşlukla zıpla (havada bir kez daha), S ile aşağı in, Shift ile atıl. Fareyle nişan al, basılı tutarak ateş et ya da şarj et, R ile şarjör değiştir. 1–9, 0, -, Z, X, C, V tuşları, Q/E ya da fare tekerleği silah değiştirir. Şövalye her dövüşte biraz daha çok şey öğrenir.'
            : 'Pick a weapon from the rack and fight the knight across the whole page, on its lines. Move with A/D, jump with W or Space (plus an air jump), drop with S, dash with Shift. Aim with the mouse, hold to fire or charge, press R to reload. Keys 1–9, 0, -, Z, X, C, V, Q/E or the mouse wheel switch weapons. The knight learns a little more every fight.'}
        </p>
      </div>
      <ul className="rack" aria-label={tr ? 'Silah rafı' : 'Weapon rack'}>
        {WEAPONS.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              className="rack-item"
              aria-pressed={w.id === weapon}
              onClick={() => {
                if (busy) return;
                unlockAudio();
                selectWeapon(w.id);
                playSfx('uiSelect');
              }}
            >
              <WeaponArt weapon={w} />
              <span className="rack-name"><span className="rack-key">{w.key.toUpperCase()}</span>{w.name[lang]}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rack-choice">
        <p className="rack-note" aria-live="polite">
          <b>{chosen.name[lang]}.</b> {chosen.note[lang]}
        </p>
        <div className="rack-choice-actions">
          <button
            type="button"
            className="link rack-mute"
            onClick={() => { unlockAudio(); toggleMute(); }}
            aria-pressed={muted}
            aria-label={muted ? (tr ? 'Sesi aç' : 'Unmute sound') : (tr ? 'Sesi kapat' : 'Mute sound')}
          >
            {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
            <span>{muted ? (tr ? 'Ses kapalı' : 'Sound off') : (tr ? 'Ses açık' : 'Sound on')}</span>
          </button>
          <button
            type="button"
            className="submit armory-take"
            onClick={() => { unlockAudio(); startFight(); }}
            disabled={busy}
          >
            {busy
              ? (tr ? 'Dövüş sürüyor' : 'Fight in progress')
              : (tr ? `${chosen.name.tr} ile dövüş` : `Fight with the ${chosen.name.en}`)}
          </button>
        </div>
      </div>
      {met > 0 && (
        <p className="rack-memory">
          {tr
            ? `Şövalye seviye ${lvl}/${MAX_LEVEL}. Onu yendiğin her dövüşte bir seviye, seni yendiğinde yarım seviye atlar ve her seviyede yeni bir hareket öğrenir. ${next ? `Sıradaki hareketi: ${next.tr}.` : 'Bütün hareketlerini öğrendi.'} Sen ${memory.playerWins}, o ${memory.knightWins} kazandı.`
            : `The knight is level ${lvl}/${MAX_LEVEL}. He climbs a level each time you beat him, half a level each time he beats you, and learns one new move per level. ${next ? `Next move: ${next.en}.` : 'He knows every move.'} You won ${memory.playerWins}, he won ${memory.knightWins}.`}{' '}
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
    <span className="hud-pips" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < value ? '' : 'is-empty'} />)}
    </span>
  );
}

// The knight's health, with a notch where each new phase begins.
function Meter({ value, max, label }) {
  return (
    <span className="hud-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <i style={{ inlineSize: `${(value / max) * 100}%` }} />
      {PHASE_AT.slice(1).map((at) => <b key={at} style={{ insetInlineStart: `${(at / max) * 100}%` }} />)}
    </span>
  );
}

// Fixed panel while fighting, and afterwards until the page is repaired.
export function FightHud({ tr }) {
  const mobile = useMobileDevice();
  const muted = useFightMute();
  const { phase, knightHp, knightPhase, playerHp, shots, hits, ammo, reloading, damaged, weapon, knightLevel, lesson } = useFight();
  const lang = tr ? 'tr' : 'en';
  const held = WEAPON[weapon];
  if (mobile || (phase === 'idle' && !damaged)) return null;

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
  const muteBtn = (
    <button
      type="button"
      className="link hud-mute"
      onClick={() => { unlockAudio(); toggleMute(); }}
      aria-pressed={muted}
      aria-label={muted ? (tr ? 'Sesi aç' : 'Unmute sound') : (tr ? 'Sesi kapat' : 'Mute sound')}
    >
      {muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
      <span>{muted ? (tr ? 'Sessiz' : 'Muted') : (tr ? 'Ses' : 'Sound')}</span>
    </button>
  );
  if (live) {
    message = phase === 'intro' ? (tr ? 'Şövalye geliyor.' : 'The knight is coming.') : null;
    actions = <><button type="button" className="link" onClick={stopFight}>{tr ? 'Bırak' : 'Stop'}</button>{muteBtn}</>;
  } else if (phase === 'won') {
    message = tr
      ? `Şövalye düştü. ${shots} mermide ${hits} isabet, %${accuracy}.`
      : `The knight is down. ${hits} hits from ${shots} rounds, ${accuracy}%.`;
    actions = <>{repairBtn}{againBtn}{muteBtn}</>;
  } else if (phase === 'lost') {
    message = tr ? `Şövalye kazandı. ${phaseName} fazına kadar geldin.` : `The knight won. You reached ${phaseName.toLowerCase()}.`;
    actions = <>{againBtn}{repairBtn}{muteBtn}</>;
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
              <span className="hud-level">{tr ? `Seviye ${knightLevel}/${MAX_LEVEL}` : `Level ${knightLevel}/${MAX_LEVEL}`}</span>
            </p>
            {live && <p className="hud-lesson hud-fade" key={`lesson-${lesson}`}>{lessonText(lesson, tr)}</p>}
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
              {WEAPONS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={w.id === weapon}
                  aria-label={w.name[lang]}
                  title={w.name[lang]}
                  onClick={() => { if (fight.get().phase === 'fighting' || fight.get().phase === 'intro') controls.pick = w.id; else selectWeapon(w.id); }}
                >
                  {w.key.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        )}
        {phase === 'fighting' && (
          <p className="hud-help hud-fade">
            {tr ? 'A/D yürü, W zıpla, Shift atıl, basılı tut saldır, Q/E ya da tuşlar silah, R şarjör, Esc bırak.' : 'A/D move, W jump, Shift dash, hold to attack, Q/E or keys switch weapons, R reload, Esc to stop.'}
          </p>
        )}
        {message && <p className="hud-msg" aria-live="polite">{message}</p>}
        <div className="hud-actions">{actions}</div>
      </div>
    </>
  );
}
