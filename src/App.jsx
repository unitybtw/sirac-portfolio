import { flushSync } from 'react-dom';
import CvButton from './components/CvButton';
import MiniSiracCrew from './components/MiniSiracCrew';
import MiniSiracCompanions from './components/MiniSiracCompanions';
import MiniSiracDrag from './components/MiniSiracDrag';
import ThemeSwitch from './components/ThemeSwitch';
import LangSwitch from './components/LangSwitch';
import { flipText } from './lib/textFlip';
import React, { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import Lenis from 'lenis';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight } from 'lucide-react';
import { createScrollFrameLoop } from './utils/scrollFrameLoop';
import { LINKEDIN_URL } from './i18n';
import GitHubCommitHistory from './GitHubCommitHistory';
import { LocalTime, CopyEmail } from './components/Details';
import { useTheme } from './hooks/useTheme';
import LanternWall from './components/LanternWall';
import Portrait from './components/Portrait';
import NameKeys from './components/NameKeys';
import LanternCover from './components/LanternCover';
import { Armory, FightHud } from './components/Armory';

// the knight and his fight are the heaviest code here and nothing waits for them
const Knight = React.lazy(() => import('./components/Knight'));
const ArcadeModal = React.lazy(() => import('./components/ArcadeModal'));

const EMAIL = 'sgoktug34@gmail.com';
const PORTRAIT = `${import.meta.env.BASE_URL}assets/portrait.webp`;

const NOVA_VIEWS = [
  { id: 'workspace', image: 'preview.webp', en: 'Workspace', trl: 'Çalışma alanı', enAlt: 'Nova Browser workspace with vertical tabs and command sidebar', trAlt: 'Dikey sekmeler ve yan panel ile Nova Browser çalışma alanı' },
  { id: 'newtab', image: 'newtab.webp', en: 'Start page', trl: 'Başlangıç', enAlt: 'Nova Browser start page with built-in ad and tracker shield', trAlt: 'Yerleşik reklam ve izleyici kalkanlı Nova Browser başlangıç ekranı' },
  { id: 'sync', image: 'sync.webp', en: 'Sync', trl: 'Eşitleme', enAlt: 'Nova Browser client-side AES-256-GCM sync pairing screen', trAlt: 'Nova Browser istemci taraflı AES-256-GCM eşitleme ekranı' },
];

function useLenis() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const lenis = new Lenis({
      lerp: 0.2, // settles in about a quarter of a second: smooth, but never behind the hand
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      smoothTouch: false,
      touchMultiplier: 1.8,
    });

    const frames = createScrollFrameLoop({
      tick: (time) => lenis.raf(time),
      isAnimating: () => lenis.isScrolling || Math.abs(lenis.velocity) > 0.01 || Math.abs(lenis.targetScroll - lenis.animatedScroll) > 0.5,
      request: (cb) => requestAnimationFrame(cb),
      cancel: (id) => cancelAnimationFrame(id),
      isVisible: () => !document.hidden,
    });

    const wake = () => frames.wake();
    const visibilityChanged = () => frames.visibilityChanged();
    window.addEventListener('wheel', wake, { passive: true });
    lenis.on('scroll', wake);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.lenis = lenis;
    window.lenisRafPause = () => frames.pause();
    window.lenisRafResume = () => frames.resume();

    const handleAnchorClick = (e) => {
      const target = e.target.closest('a');
      if (e.defaultPrevented || !target) return;
      const href = target.getAttribute('href');
      if (!href || !href.startsWith('#') || href === '#') return;
      const section = document.querySelector(href);
      if (!section) return;
      e.preventDefault();
      lenis.resize();
      if (href === '#top') lenis.scrollTo(0, { duration: 0.85 });
      else lenis.scrollTo(section, { duration: 0.9 });
      frames.wake();
      // what the browser would have done for a plain anchor: the address, and where Tab goes next
      if (window.location.hash !== href) window.history.pushState(null, '', href === '#top' ? window.location.pathname + window.location.search : href);
      if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1');
      section.focus({ preventScroll: true });
    };
    document.addEventListener('click', handleAnchorClick);

    return () => {
      document.removeEventListener('click', handleAnchorClick);
      window.removeEventListener('wheel', wake);
      document.removeEventListener('visibilitychange', visibilityChanged);
      lenis.off('scroll', wake);
      frames.dispose();
      if (window.lenis === lenis) window.lenis = undefined;
      window.lenisRafPause = undefined;
      window.lenisRafResume = undefined;
      lenis.destroy();
    };
  }, []);
}

// One row of the experience and education tables. Opens to show details.
function Entry({ entry, open, onToggle, tr }) {
  const id = `entry-${entry.id}`;
  return (
    <li className={`entry${open ? ' is-open' : ''}`}>
      <button type="button" className="entry-row" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="entry-period">{entry.period}</span>
        <span className="entry-title">{entry.title}</span>
        <span className="entry-place">{entry.place}</span>
        <span className="entry-toggle" aria-hidden="true" />
        <span className="sr-only">{open ? (tr ? 'Kapat' : 'Close') : (tr ? 'Ayrıntıları göster' : 'Show details')}</span>
      </button>
      <div className="entry-body" id={id} role="region" aria-label={entry.title}>
        <div className="entry-body-inner">
          {entry.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      </div>
    </li>
  );
}

function App() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const baseUrl = import.meta.env.BASE_URL;
  const { theme, toggle: toggleTheme } = useTheme();

  const gamesRef = useRef(null);
  const [novaViewIdx, setNovaViewIdx] = useState(0);
  const [openEntry, setOpenEntry] = useState('unity');
  const [isArcadeOpen, setIsArcadeOpen] = useState(false);
  const [arcadeHasOpened, setArcadeHasOpened] = useState(false);
  const [activeGameId, setActiveGameId] = useState(null);
  const [gameReloadKey, setGameReloadKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const [formState, setFormState] = useState({ name: '', email: '', message: '' });
  const [submitStatus, setSubmitStatus] = useState('idle');

  useLenis();

  const openArcade = useCallback((gameId = null) => {
    setArcadeHasOpened(true);
    setActiveGameId(gameId);
    setIsArcadeOpen(true);
    if (gameId) setGameReloadKey((prev) => prev + 1);
  }, []);

  const preloadArcade = useCallback(() => {
    import('./components/ArcadeModal');
  }, []);

  const toggleLanguage = (origin) => {
    const nextLang = tr ? 'en' : 'tr';
    flipText(() => flushSync(() => { i18n.changeLanguage(nextLang); }), origin);
    try { localStorage.setItem('lang', nextLang); } catch { /* storage blocked: the choice lasts for this visit */ }
  };

  useEffect(() => {
    document.documentElement.lang = tr ? 'tr' : 'en';
  }, [tr]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setLoaded(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // The browser looks for #contact before React has drawn it, so a shared link would open at the top.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const target = id && id !== 'top' && window.scrollY < 2 ? document.getElementById(id) : null;
    target?.scrollIntoView();
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    setFormState((prev) => ({ ...prev, [name]: value }));
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setSubmitStatus('sending');
    try {
      const response = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: import.meta.env.VITE_WEB3FORMS_KEY,
          name: formState.name,
          email: formState.email,
          message: formState.message,
          subject: `New Portfolio Message from ${formState.name}`,
        }),
      });
      const result = await response.json();
      if (result.success) {
        setSubmitStatus('success');
        setFormState({ name: '', email: '', message: '' });
      } else {
        setSubmitStatus('error');
      }
    } catch {
      setSubmitStatus('error');
    }
  };

  const experience = tr
    ? [
        {
          id: 'nova', period: '2024 – bugün', title: 'Masaüstü ve tarayıcı mühendisi', place: 'Nova Browser',
          paragraphs: [
            'Electron, React, TypeScript ve Vite ile geliştiricilere yönelik açık kaynaklı Nova Browser’ı tasarlayıp geliştirdim. Çoklu süreç izolasyonu, yerel WebGPU yapay zekâ çıkarımı ve dahili Model Context Protocol (MCP) sunucusu tek mimaride birleştirildi.',
            'İstemci taraflı AES-256-GCM şifrelemeyle hesap gerektirmeyen sıfır-bilgi (E2EE) cihazlar arası eşitleme ve Chromium ağ katmanında yerleşik reklam/izleyici engelleme kalkanı geliştirdim.',
          ],
        },
        {
          id: 'unity', period: '2023 – bugün', title: 'Unity oyun geliştirici', place: 'Game jam ve kişisel projeler',
          paragraphs: [
            'The Lighten Road’da beş kişilik ekibin baş geliştiricisi ve sistem mimarıydım: Unity 6 ve URP 2D ile üç bölümün entegrasyonunu, köz ekonomisini, mercek ve ayna bulmacalarını ve Windows/macOS sürümlerini üstlendim.',
            'IKU Halloween Jam ’26 için Unity ve C# ile stilize 3D noir gizem oyunu A.M.I.R. — Case: Found Nothing’i geliştirdim. Beş farklı sahnede analog kamera vizörü, kadraj bulmacaları ve fiziksel baskı delil sistemi kurguladım.',
            'Global Game Jam ’26’da Legend of the Three Masks’i geliştirdim: üç maskeyle yetenek değiştirilen, devriye gezen muhafızları, gizli geçitleri ve tuzakları olan 2D piksel sanat bir bulmaca platform oyunu.',
          ],
        },
        {
          id: 'macos', period: '2024 – 2025', title: 'Native macOS geliştirici', place: 'Signal, Aether Command',
          paragraphs: [
            'Swift ve Core Audio kullanarak 15+ mekanik klavye profiliyle 4 ms altı gecikmeli ses geri bildirimi ve canlı WPM takibi sunan Signal menü çubuğu uygulamasını geliştirdim.',
            'Apple Vision API ve AppKit ile Mac kamerasından el hareketlerini (Pinch, Fist, Swipes) düşük CPU kullanımıyla sistem kısayollarına eşleyen Aether Command aracını oluşturdum.',
          ],
        },
        {
          id: 'oss', period: '2022 – bugün', title: 'Açık kaynak ve web sistemleri', place: '@unitybtw',
          paragraphs: ['@unitybtw altında açık kaynaklı araçlar, geliştirici yazılımları ve opak-origin iframe izolasyonuna sahip 62 oyunluk WebAssembly/WebGL retro arcade kataloğu sürdürüyorum.'],
        },
      ]
    : [
        {
          id: 'nova', period: '2024 – now', title: 'Desktop and browser engineer', place: 'Nova Browser',
          paragraphs: [
            'Architected and built Nova Browser, an open-source developer browser powered by Electron, React, TypeScript, and Vite. Combines multi-process isolation, on-device WebGPU inference, and a native Model Context Protocol (MCP) server.',
            'Engineered zero-knowledge client-side AES-256-GCM sync without user accounts alongside Chromium network-layer ad and tracker interception.',
          ],
        },
        {
          id: 'unity', period: '2023 – now', title: 'Unity game developer', place: 'Game jams and personal projects',
          paragraphs: [
            'Lead developer and systems architect on The Lighten Road, a team of five: built level integration, the ember economy, lens and mirror puzzles, and the Windows and macOS builds in Unity 6 and URP 2D.',
            'Developed A.M.I.R. — Case: Found Nothing in Unity and C# for IKU Halloween Jam ’26: a stylized 3D noir mystery featuring an analog camera viewfinder, framing puzzles, and a 3-photo physical print dossier.',
            'Built Legend of the Three Masks at Global Game Jam ’26: a 2D pixel-art puzzle platformer where three masks change what you can do, with guard AI, hidden passages, and traps.',
          ],
        },
        {
          id: 'macos', period: '2024 – 2025', title: 'Native macOS developer', place: 'Signal, Aether Command',
          paragraphs: [
            'Created Signal, a native Swift and Core Audio macOS menu bar utility delivering sub-4ms mechanical keyboard audio feedback across 15+ profiles with real-time WPM telemetry.',
            'Built Aether Command using Swift, Apple Vision API, and AppKit to map touchless camera hand gestures (Pinch, Fist, Swipes) to system actions with minimal CPU overhead.',
          ],
        },
        {
          id: 'oss', period: '2022 – now', title: 'Open source and web systems', place: '@unitybtw',
          paragraphs: ['Maintaining open-source repositories under @unitybtw, including developer utilities and a 62-title WebAssembly/WebGL retro arcade isolated inside opaque-origin sandboxed iframes.'],
        },
      ];

  const education = tr
    ? [
        { id: 'iku', period: '2025 – bugün', title: 'Dijital Oyun Tasarımı', place: 'İstanbul Kültür Üniversitesi', paragraphs: [t('timeline_event_3_desc')] },
        { id: 'school', period: '2020 – 2024', title: 'Lise, sayısal alan', place: 'Cahit Zarifoğlu Lisesi', paragraphs: [t('timeline_event_1_desc')] },
      ]
    : [
        { id: 'iku', period: '2025 – now', title: 'B.Sc. Digital Game Design', place: 'Istanbul Kultur University', paragraphs: [t('timeline_event_3_desc')] },
        { id: 'school', period: '2020 – 2024', title: 'High school, science and mathematics', place: 'Cahit Zarifoğlu Lisesi', paragraphs: [t('timeline_event_1_desc')] },
      ];

  const games = [
    {
      id: 'lighten',
      kind: tr ? '2D bulmaca platform' : '2D puzzle platformer',
      context: tr ? '5 kişilik ekip, ekip lideri' : 'Team of 5, lead developer',
      name: 'The Lighten Road',
      description: tr
        ? 'Elinde tek bir köz feneri olan bir araştırmacıyla terk edilmiş bir şirket arşivinin üç zifiri karanlık katına iniyorsun. Her adım, her işaret fişeği ve çalıştırdığın her makine yakıttan yiyor. Köz damarlarıyla kapıları ve asansörleri çalıştırıyor, merceklerle kristallerin içinden geçiyor, aynalarla ışığı yönlendiriyorsun.'
        : 'You carry a single ember lantern down through three pitch-black floors of an abandoned corporate archive. Every step, flare and powered machine costs fuel. Ember veins run doors and elevators, lenses let you phase through crystal, and mirrors bend the light.',
      role: tr
        ? 'Üç bölümün oyun entegrasyonu, köz ekonomisi ve devreleri, mercek ve ayna sistemleri, LUMEN-OS arşiv terminali, menü ve arayüz, DualSense desteği, Windows ve macOS sürümleri.'
        : 'Integrated all three levels and built the ember economy and circuits, the lens and mirror systems, the LUMEN-OS archive terminal, menus and UI, DualSense support, and the Windows and macOS builds.',
      stack: 'Unity 6, URP 2D, C#',
      image: `${baseUrl}assets/lighten.webp`,
      shot: `${baseUrl}assets/lighten-play.webp`,
      w: 630,
      h: 500,
      pixel: true,
      links: [
        { label: tr ? 'itch.io’da oyna' : 'Play on itch.io', url: 'https://unitybtw.itch.io/the-lighten-road' },
        { label: tr ? 'Kaynak kodu' : 'Source', url: 'https://github.com/unitybtw/the-lighten-road' },
      ],
    },
    {
      id: 'amir',
      kind: tr ? '3D gizem' : '3D mystery',
      context: 'IKU Halloween Jam ’26',
      name: t('games.amir_title'),
      description: t('games.amir_desc'),
      stack: 'Unity, C#, URP',
      image: `${baseUrl}assets/amir.webp`,
      shot: `${baseUrl}assets/amir-play.webp`,
      w: 1376,
      h: 753,
      links: [{ label: tr ? 'itch.io’da oyna' : 'Play on itch.io', url: 'https://unitybtw.itch.io/amir' }],
    },
    {
      id: 'masks',
      kind: tr ? '2D bulmaca platform' : '2D puzzle platformer',
      context: 'Global Game Jam ’26',
      name: t('games.m_title'),
      description: t('games.m_desc'),
      stack: 'Unity 2D, C#',
      image: `${baseUrl}assets/masks.webp`,
      w: 1376,
      h: 768,
      links: [{ label: tr ? 'itch.io’da oyna' : 'Play on itch.io', url: 'https://unitybtw.itch.io/legend-of-the-three-masks' }],
    },
  ];

  const nova = {
    id: 'nova',
    kind: tr ? 'Masaüstü tarayıcı' : 'Desktop browser',
    context: tr ? 'Açık kaynak' : 'Open source',
    name: t('games.nova_title'),
    description: t('games.nova_desc'),
    stack: 'Electron, TypeScript, React, WebGPU',
    isNova: true,
    links: [
      { label: tr ? 'Sürümler' : 'Releases', url: 'https://github.com/unitybtw/nova-browser/releases' },
      { label: tr ? 'Kaynak kodu' : 'Source', url: 'https://github.com/unitybtw/nova-browser' },
    ],
  };

  const more = [
    { id: 'signal', name: t('games.signal_title'), kind: 'macOS', stack: 'Swift, Core Audio', url: 'https://github.com/unitybtw/Signal-macOS' },
    { id: 'aether', name: t('games.aether_title'), kind: 'macOS', stack: 'Swift, Vision, AppKit', url: 'https://github.com/unitybtw/aether-command' },
    { id: 'arcade', name: t('arcade_title'), kind: tr ? 'Web, 62 oyun' : 'Web, 62 games', stack: 'WebAssembly, WebGL', arcade: true },
  ];

  const currentNova = NOVA_VIEWS[novaViewIdx];

  const renderProject = (p) => (
    <article key={p.id} className="project">
      {p.isNova ? (
        <div className="project-media">
          <img
            key={currentNova.id}
            src={`${baseUrl}assets/nova/${currentNova.image}`}
            alt={tr ? currentNova.trAlt : currentNova.enAlt}
            width="1440"
            height="900"
            loading="lazy"
            decoding="async"
          />
        </div>
      ) : (
        <LanternCover cover={p.image} shot={p.shot} name={p.name} width={p.w} height={p.h} pixel={p.pixel} tr={tr} />
      )}
      <div className="project-text">
        <p className="project-meta">
          <span>{p.kind}</span>
          <span>{p.context}</span>
        </p>
        <h3 className="project-name">{p.name}</h3>
        <p className="project-desc">{p.description}</p>
        {p.role && <p className="project-role"><strong>{tr ? 'Benim kısmım: ' : 'My part: '}</strong>{p.role}</p>}
        <p className="project-stack">{p.stack}</p>
        {p.isNova && (
          <div className="views" role="group" aria-label={tr ? 'Nova Browser ekranları' : 'Nova Browser screens'}>
            {NOVA_VIEWS.map((v, i) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={novaViewIdx === i}
                className={`view${novaViewIdx === i ? ' is-active' : ''}`}
                onClick={() => setNovaViewIdx(i)}
              >
                {tr ? v.trl : v.en}
              </button>
            ))}
          </div>
        )}
        <div className="project-links">
          {p.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="link">
              {l.label}<ArrowUpRight size={14} aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>
    </article>
  );
  const toggleEntry = (id) => setOpenEntry((cur) => (cur === id ? null : id));

  return (
    <>
      <a href="#work" className="skip-link">{tr ? 'Projelere atla' : 'Skip to work'}</a>

      <header className={`header${scrolled ? ' is-scrolled' : ''}`}>
        <a href="#top" className="header-name">Siraç <span className="middle-name">Göktuğ </span>Şimşek</a>
        <nav className="header-nav" aria-label={tr ? 'Ana gezinme' : 'Primary navigation'}>
          <a href="#work" className="nav-link hide-sm">{tr ? 'Oyunlar' : 'Games'}</a>
          <a href="#software" className="nav-link hide-sm">{tr ? 'Yazılım' : 'Software'}</a>
          <a href="#experience" className="nav-link hide-sm">{tr ? 'Deneyim' : 'Experience'}</a>
          <a href="#contact" className="nav-link">{tr ? 'İletişim' : 'Contact'}</a>
          <ThemeSwitch theme={theme} onToggle={toggleTheme} tr={tr} />
          <LangSwitch tr={tr} onToggle={toggleLanguage} />
          <CvButton href={`${baseUrl}cv.pdf`} tr={tr} />
        </nav>
      </header>

      <main id="top">
        {/* ── Hero ── */}
        <section className={`hero grid${loaded ? ' is-loaded' : ''}`} aria-labelledby="hero-name">
          <NameKeys tr={tr} />

          <Portrait
            src={PORTRAIT}
            alt={tr ? 'Siraç Göktuğ Şimşek’in portresi' : 'Portrait of Siraç Göktuğ Şimşek'}
            tr={tr}
            theme={theme}
          />

          <dl className="facts">
            <div className="fact">
              <dt>{tr ? 'Oyun geliştirici' : 'Game developer'}</dt>
              <dd>Unity, C#, URP, Blender</dd>
            </div>
            <div className="fact">
              <dt>{tr ? 'Yazılım geliştirici' : 'Software engineer'}</dt>
              <dd>Electron, TypeScript, Swift</dd>
            </div>
            <div className="fact">
              <dt>{tr ? 'İstanbul' : 'Istanbul'}</dt>
              <dd><LocalTime tr={tr} /></dd>
            </div>
            <div className="fact">
              <dt>{tr ? 'Durum' : 'Status'}</dt>
              <dd><span className="status-dot" aria-hidden="true" />{tr ? 'Staj ve işe açık' : 'Open to internships and jobs'}</dd>
            </div>
          </dl>
        </section>

        {/* ── About ── */}
        <section className="section grid" id="about" aria-labelledby="about-title">
          <h2 id="about-title" className="section-label">{tr ? 'Hakkımda' : 'About'}</h2>
          <div className="section-body">
            <p className="statement">
              {tr
                ? 'Unity ile oyun, Electron ve Swift ile masaüstü yazılımı geliştiriyorum. İki tarafta da aynı şeyi önemsiyorum: bir tuşa bastığında hemen cevap veren, sade bir mimari.'
                : 'I make games in Unity and desktop software in Electron and Swift. On both sides I care about the same thing: software that answers the moment you press a key, built on an architecture that stays simple.'}
            </p>
            <p className="bio">
              {tr
                ? 'İstanbul Kültür Üniversitesi’nde Dijital Oyun Tasarımı okuyorum. Fizik tabanlı karakter kontrolcüleri ve 3D oynanış sistemleri kuruyorum; oyunların dışında açık kaynak bir tarayıcı ve macOS araçları yazıyorum.'
                : 'I study Digital Game Design at Istanbul Kultur University. I build physics-driven character controllers and 3D gameplay systems, and outside games I write an open-source browser and macOS utilities.'}
            </p>
            <div className="skills">
              <div>
                <h3 className="skills-title">{tr ? 'Oyun' : 'Games'}</h3>
                <ul><li>Unity 3D</li><li>C#</li><li>URP</li><li>Blender</li></ul>
              </div>
              <div>
                <h3 className="skills-title">{tr ? 'Yazılım' : 'Software'}</h3>
                <ul><li>TypeScript</li><li>React</li><li>Electron</li><li>Swift</li></ul>
              </div>
              <div>
                <h3 className="skills-title">{tr ? 'Web ve grafik' : 'Web and graphics'}</h3>
                <ul><li>WebGPU</li><li>WebGL</li><li>WebAssembly</li><li>Vite</li></ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── Games: lantern-lit pixel wall behind ── */}
        <div className="games-band" id="work" ref={gamesRef}>
          <LanternWall hostRef={gamesRef} />
          <section className="section grid" aria-labelledby="games-title">
            <div className="section-label">
              <h2 id="games-title">{tr ? 'Oyunlar' : 'Games'}</h2>
              <p className="lantern-hint">
                {tr ? 'Fener imleci takip eder. Fişek için basılı tut.' : 'The lantern follows your cursor. Hold to flare.'}
              </p>
            </div>
            <div className="section-body">
              <div className="projects">{games.map(renderProject)}</div>
            </div>
          </section>
        </div>

        {/* ── Software ── */}
        <section className="section grid" id="software" aria-labelledby="software-title">
          <h2 id="software-title" className="section-label">{tr ? 'Yazılım' : 'Software'}</h2>
          <div className="section-body">
            <div className="projects">{renderProject(nova)}</div>

            <h3 className="sub-label">{tr ? 'Diğer işler' : 'More work'}</h3>
            <ul className="table">
              {more.map((m) => (
                <li key={m.id}>
                  {m.arcade ? (
                    <button type="button" className="table-row" id="arcade" onClick={() => openArcade(null)} onMouseEnter={preloadArcade}>
                      <span className="table-main">{m.name}</span>
                      <span className="table-aside">{m.kind}</span>
                      <span className="table-aside hide-sm">{m.stack}</span>
                      <span className="table-go">{tr ? 'Aç' : 'Open'}</span>
                    </button>
                  ) : (
                    <a className="table-row" href={m.url} target="_blank" rel="noopener noreferrer">
                      <span className="table-main">{m.name}</span>
                      <span className="table-aside">{m.kind}</span>
                      <span className="table-aside hide-sm">{m.stack}</span>
                      <span className="table-go"><ArrowUpRight size={16} aria-label={tr ? 'GitHub’da aç' : 'Open on GitHub'} /></span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Experience ── */}
        <section className="section grid" id="experience" aria-labelledby="experience-title">
          <h2 id="experience-title" className="section-label">{tr ? 'Deneyim' : 'Experience'}</h2>
          <div className="section-body">
            <ul className="entries">
              {experience.map((e) => (
                <Entry key={e.id} entry={e} tr={tr} open={openEntry === e.id} onToggle={() => toggleEntry(e.id)} />
              ))}
            </ul>
          </div>
        </section>

        <section className="section section--tight grid" id="education" aria-labelledby="education-title">
          <h2 id="education-title" className="section-label">{tr ? 'Eğitim' : 'Education'}</h2>
          <div className="section-body">
            <ul className="entries">
              {education.map((e) => (
                <Entry key={e.id} entry={e} tr={tr} open={openEntry === e.id} onToggle={() => toggleEntry(e.id)} />
              ))}
            </ul>
          </div>
        </section>

        {/* ── Open source ── */}
        <section className="section grid" aria-labelledby="activity-title">
          <h2 id="activity-title" className="section-label">{tr ? 'Açık kaynak' : 'Open source'}</h2>
          <div className="section-body">
            <div id="github-activity" className="activity-band-wrap">
              <GitHubCommitHistory />
            </div>
          </div>
        </section>
      </main>

      {/* ── Contact ── */}
      <footer className="section contact grid" id="contact" aria-labelledby="contact-title">
        <h2 id="contact-title" className="section-label">{tr ? 'İletişim' : 'Contact'}</h2>
        <div className="section-body">
          <p className="contact-lede">
            {tr
              ? 'Staj, iş ya da bir game jam ekibi için yaz. Genelde aynı gün dönüyorum.'
              : 'Write about an internship, a job or a game jam team. I usually reply the same day.'}
          </p>
          <a href={`mailto:${EMAIL}`} className="contact-email">{EMAIL}</a>
          <div className="contact-actions">
            <CopyEmail email={EMAIL} tr={tr} />
            <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className="link">LinkedIn<ArrowUpRight size={14} aria-hidden="true" /></a>
            <a href="https://github.com/unitybtw" target="_blank" rel="noopener noreferrer" className="link">GitHub<ArrowUpRight size={14} aria-hidden="true" /></a>
            <a href="https://unitybtw.itch.io" target="_blank" rel="noopener noreferrer" className="link">itch.io<ArrowUpRight size={14} aria-hidden="true" /></a>
            <a href={`${baseUrl}cv.pdf`} target="_blank" rel="noopener noreferrer" className="link">{tr ? 'CV (PDF)' : 'Résumé (PDF)'}<ArrowUpRight size={14} aria-hidden="true" /></a>
          </div>

          <form onSubmit={handleFormSubmit} className="form">
            <div className="field">
              <label htmlFor="name">{t('form_name')}</label>
              <input type="text" id="name" name="name" autoComplete="name" value={formState.name} onChange={handleFormChange} required disabled={submitStatus === 'sending'} />
            </div>
            <div className="field">
              <label htmlFor="email">{t('form_email')}</label>
              <input type="email" id="email" name="email" autoComplete="email" value={formState.email} onChange={handleFormChange} required disabled={submitStatus === 'sending'} />
            </div>
            <div className="field field--wide">
              <label htmlFor="message">{t('form_message')}</label>
              <textarea id="message" name="message" rows={4} value={formState.message} onChange={handleFormChange} required disabled={submitStatus === 'sending'} />
            </div>
            <div className="form-foot">
              <button type="submit" className="submit" disabled={submitStatus === 'sending'}>
                {submitStatus === 'sending' ? t('form_sending') : t('form_submit')}
              </button>
              {submitStatus === 'success' && <p className="form-status" role="status">{t('form_success')}</p>}
              {submitStatus === 'error' && <p className="form-status is-error" role="alert">{t('form_error')}</p>}
            </div>
          </form>
        </div>

        <Armory tr={tr} />

        <div className="colophon">
          <span>© {new Date().getFullYear()} Siraç Göktuğ Şimşek</span>
          <span>
            {tr ? 'Son derleme ' : 'Last build '}
            {new Intl.DateTimeFormat(tr ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(import.meta.env.VITE_BUILD_TIME || Date.now()))}
            {import.meta.env.VITE_BUILD_HASH ? `, ${import.meta.env.VITE_BUILD_HASH}` : ''}
          </span>
          <a href="#top" className="link">{tr ? 'Başa dön' : 'Back to top'}</a>
        </div>
      </footer>

      <Suspense fallback={null}><Knight /></Suspense>
      <FightHud tr={tr} />
      {/* tiny Siraçs: on the portrait, by the contact button, bringing in each section; all can be picked up */}
      <MiniSiracCompanions />
      <MiniSiracCrew />
      <MiniSiracDrag />

      {(isArcadeOpen || arcadeHasOpened) && (
        <Suspense fallback={null}>
          <ArcadeModal
            isOpen={isArcadeOpen}
            setIsOpen={setIsArcadeOpen}
            activeGameId={activeGameId}
            setActiveGameId={setActiveGameId}
            gameReloadKey={gameReloadKey}
            setGameReloadKey={setGameReloadKey}
          />
        </Suspense>
      )}
    </>
  );
}

export default App;
