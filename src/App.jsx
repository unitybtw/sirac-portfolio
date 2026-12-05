import React, { useEffect, useState, useCallback, Suspense } from 'react';
import Lenis from 'lenis';
import { useTranslation } from 'react-i18next';
import { MotionConfig } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { createScrollFrameLoop } from './utils/scrollFrameLoop';
import { LINKEDIN_URL } from './i18n';
import GitHubCommitHistory from './GitHubCommitHistory';

const ArcadeModal = React.lazy(() => import('./components/ArcadeModal'));

const NOVA_VIEWS = [
  {
    id: 'workspace',
    image: 'preview.webp',
    enLabel: 'Vertical Tabs & Sidebar',
    trLabel: 'Dikey Sekme & Yan Panel',
    enAlt: 'Nova Browser workspace with vertical tabs and command sidebar',
    trAlt: 'Dikey sekmeler ve yan panel ile Nova Browser çalışma alanı',
  },
  {
    id: 'newtab',
    image: 'newtab.webp',
    enLabel: 'Start Page & Ad Shield',
    trLabel: 'Başlangıç & Gizlilik Kalkanı',
    enAlt: 'Nova Browser start page with built-in ad and tracker shield',
    trAlt: 'Yerleşik reklam ve izleyici kalkanlı Nova Browser başlangıç ekranı',
  },
  {
    id: 'sync',
    image: 'sync.webp',
    enLabel: 'Zero-Knowledge E2EE Sync',
    trLabel: 'Uçtan Uca Şifreli Eşitleme',
    enAlt: 'Nova Browser client-side AES-256-GCM sync pairing screen',
    trAlt: 'Nova Browser istemci taraflı AES-256-GCM eşitleme ekranı',
  },
];

function App() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const baseUrl = import.meta.env.BASE_URL;

  // Hero entrance choreography matching Juice design
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [heroTitleVisible, setHeroTitleVisible] = useState(false);
  const [heroNavVisible, setHeroNavVisible] = useState(false);
  const [heroDotVisible, setHeroDotVisible] = useState(false);

  // Interactive project showcase & Arcade state
  const [visibleSections, setVisibleSections] = useState(() => new Set());
  const [novaViewIdx, setNovaViewIdx] = useState(0);
  const [isArcadeOpen, setIsArcadeOpen] = useState(false);
  const [arcadeHasOpened, setArcadeHasOpened] = useState(false);
  const [activeGameId, setActiveGameId] = useState(null);
  const [gameReloadKey, setGameReloadKey] = useState(0);

  // Contact form state (Web3Forms)
  const [formState, setFormState] = useState({ name: '', email: '', message: '' });
  const [submitStatus, setSubmitStatus] = useState('idle');

  const openArcade = useCallback((gameId = null) => {
    setArcadeHasOpened(true);
    setActiveGameId(gameId);
    setIsArcadeOpen(true);
    if (gameId) setGameReloadKey((prev) => prev + 1);
  }, []);

  const preloadArcade = useCallback(() => {
    import('./components/ArcadeModal');
  }, []);

  const toggleLanguage = () => {
    const nextLang = tr ? 'en' : 'tr';
    i18n.changeLanguage(nextLang);
    document.documentElement.lang = nextLang;
  };

  // Clear legacy intro pending gate & keep dark token active for GitHub/Arcade
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('mini-crew-pending');
    root.classList.add('dark');
    root.dataset.intro = 'skip';
    root.lang = tr ? 'tr' : 'en';
  }, [tr]);

  // Choreographed hero entrance (respects reduced motion)
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setHeroLoaded(true);
      setHeroTitleVisible(true);
      setHeroNavVisible(true);
      setHeroDotVisible(true);
      return;
    }

    const raf = requestAnimationFrame(() => setHeroLoaded(true));
    const t1 = window.setTimeout(() => setHeroTitleVisible(true), 180);
    const t2 = window.setTimeout(() => setHeroNavVisible(true), 780);
    const t3 = window.setTimeout(() => setHeroDotVisible(true), 920);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, []);

  // Scroll-reveal observer stored in React state so re-renders never wipe .is-visible
  useEffect(() => {
    const ids = ['about', 'experience', 'education', 'projects', 'contact'];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      setVisibleSections(new Set(ids));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const newlyVisible = [];
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.target.id) {
            newlyVisible.push(entry.target.id);
            observer.unobserve(entry.target);
          }
        });
        if (newlyVisible.length > 0) {
          setVisibleSections((prev) => {
            const next = new Set(prev);
            newlyVisible.forEach((id) => next.add(id));
            return next;
          });
        }
      },
      { threshold: 0.08 }
    );

    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  // Smooth Lenis scroll & anchor navigation
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({
      duration: 1.05,
      easing: (x) => Math.min(1, 1.001 - Math.pow(2, -10 * x)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 0.95,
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
      if (href === '#hero') {
        lenis.scrollTo(0, { duration: 0.85 });
      } else {
        lenis.scrollTo(section, { duration: 0.9 });
      }
      frames.wake();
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
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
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

  const experienceEntries = tr
    ? [
        {
          role: 'MASAÜSTÜ & TARAYICI MÜHENDİSİ',
          period: '2024 – GÜNÜMÜZ',
          paragraphs: [
            'Electron, React, TypeScript ve Vite ile geliştiricilere yönelik açık kaynaklı Nova Browser’ı tasarlayıp geliştirdim. Çoklu süreç izolasyonu, yerel WebGPU yapay zekâ çıkarımı ve dahili Model Context Protocol (MCP) sunucusu tek mimaride birleştirildi.',
            'İstemci taraflı AES-256-GCM şifrelemeyle hesap gerektirmeyen sıfır-bilgi (E2EE) cihazlar arası eşitleme ve Chromium ağ katmanında yerleşik reklam/izleyici engelleme kalkanı geliştirdim.',
          ],
        },
        {
          role: 'UNITY OYUN GELİŞTİRİCİ',
          period: '2023 – GÜNÜMÜZ',
          paragraphs: [
            'IKU Halloween Jam ’26 için Unity ve C# ile stilize 3D noir gizem oyunu A.M.I.R. — Case: Found Nothing’i geliştirdim. Beş farklı sahnede analog kamera vizörü, kadraj bulmacaları ve fiziksel baskı delil sistemi kurguladım.',
            'Itch.io üzerinde yayınlanan Legend of the Three Masks için URP render pipeline optimizasyonu, fizik tabanlı karakter kontrolcüleri ve Blender düşük poligon 3D sahne üretimi gerçekleştirdim.',
          ],
        },
        {
          role: 'NATIVE MACOS GELİŞTİRİCİ',
          period: '2024 – 2025',
          paragraphs: [
            'Swift ve Core Audio kullanarak 15+ mekanik klavye profiliyle 4 ms altı gecikmeli ses geri bildirimi ve canlı WPM takibi sunan Signal menü çubuğu uygulamasını geliştirdim.',
            'Apple Vision API ve AppKit ile Mac kamerasından el hareketlerini (Pinch, Fist, Swipes) düşük CPU kullanımıyla sistem kısayollarına eşleyen Aether Command aracını oluşturdum.',
          ],
        },
        {
          role: 'AÇIK KAYNAK & WEB SİSTEMLERİ',
          period: '2022 – GÜNÜMÜZ',
          paragraphs: [
            '@unitybtw altında açık kaynaklı araçlar, geliştirici yazılımları ve opak-origin iframe izolasyonuna sahip 62 oyunluk WebAssembly/WebGL retro arcade kataloğu sürdürüyorum.',
          ],
        },
      ]
    : [
        {
          role: 'DESKTOP & BROWSER ENGINEER',
          period: '2024 – PRESENT',
          paragraphs: [
            'Architected and built Nova Browser, an open-source developer browser powered by Electron, React, TypeScript, and Vite. Combines multi-process isolation, on-device WebGPU inference, and a native Model Context Protocol (MCP) server.',
            'Engineered zero-knowledge client-side AES-256-GCM sync without user accounts alongside Chromium network-layer ad and tracker interception.',
          ],
        },
        {
          role: 'UNITY GAME DEVELOPER',
          period: '2023 – PRESENT',
          paragraphs: [
            'Developed A.M.I.R. — Case: Found Nothing in Unity and C# for IKU Halloween Jam ’26: a stylized 3D noir mystery featuring an analog camera viewfinder, framing puzzles, and a 3-photo physical print dossier.',
            'Built Legend of the Three Masks (itch.io) with physics-driven C# character controllers, URP scene optimization, and low-poly 3D environments modeled in Blender.',
          ],
        },
        {
          role: 'NATIVE MACOS DEVELOPER',
          period: '2024 – 2025',
          paragraphs: [
            'Created Signal, a native Swift and Core Audio macOS menu bar utility delivering sub-4ms mechanical keyboard audio feedback across 15+ profiles with real-time WPM telemetry.',
            'Built Aether Command using Swift, Apple Vision API, and AppKit to map touchless camera hand gestures (Pinch, Fist, Swipes) to system actions with minimal CPU overhead.',
          ],
        },
        {
          role: 'OPEN-SOURCE & WEB SYSTEMS',
          period: '2022 – PRESENT',
          paragraphs: [
            'Maintaining open-source repositories under @unitybtw, including developer utilities and a 62-title WebAssembly/WebGL retro arcade isolated inside opaque-origin sandboxed iframes.',
          ],
        },
      ];

  const projects = [
    {
      id: 'nova',
      index: '01',
      category: tr ? 'MASAÜSTÜ TARAYICI · ELECTRON' : 'DESKTOP BROWSER · ELECTRON',
      name: t('games.nova_title'),
      description: t('games.nova_desc'),
      stack: 'Electron · TypeScript · React · WebGPU · MCP',
      isNova: true,
      links: [
        { label: tr ? 'Sürümleri incele' : 'Explore releases', url: 'https://github.com/unitybtw/nova-browser/releases' },
        { label: tr ? 'Kaynak kodu' : 'Source code', url: 'https://github.com/unitybtw/nova-browser' },
      ],
    },
    {
      id: 'amir',
      index: '02',
      category: 'IKU HALLOWEEN JAM ’26 · UNITY',
      name: t('games.amir_title'),
      description: t('games.amir_desc'),
      stack: 'Unity · C# · URP · Analog Camera · Windows',
      image: `${baseUrl}assets/amir.webp`,
      imageWidth: 1376,
      imageHeight: 753,
      links: [
        { label: tr ? 'Itch.io’da incele' : 'View on itch.io', url: 'https://unitybtw.itch.io/amir' },
      ],
    },
    {
      id: 'masks',
      index: '03',
      category: tr ? '3D MACERA · UNITY' : '3D ADVENTURE · UNITY',
      name: t('games.m_title'),
      description: t('games.m_desc'),
      stack: 'Unity · C# · URP · Blender',
      image: `${baseUrl}assets/masks.webp`,
      imageWidth: 1376,
      imageHeight: 768,
      links: [
        { label: tr ? 'Oyunu incele' : 'Explore game', url: 'https://unitybtw.itch.io/legend-of-the-three-masks' },
      ],
    },
    {
      id: 'signal',
      index: '04',
      category: 'NATIVE MACOS · SWIFT',
      name: t('games.signal_title'),
      description: t('games.signal_desc'),
      stack: 'Swift · SwiftUI · Core Audio',
      links: [
        { label: tr ? 'Kaynak kodu' : 'View source', url: 'https://github.com/unitybtw/Signal-macOS' },
      ],
    },
    {
      id: 'aether',
      index: '05',
      category: 'MACOS VISION · SWIFT',
      name: t('games.aether_title'),
      description: t('games.aether_desc'),
      stack: 'Swift · Vision API · AppKit',
      links: [
        { label: tr ? 'Kaynak kodu' : 'View source', url: 'https://github.com/unitybtw/aether-command' },
      ],
    },
  ];

  const currentNova = NOVA_VIEWS[novaViewIdx];

  return (
    <MotionConfig reducedMotion="user">
      {/* ── HERO BAND ── */}
      <header
        className={`band band--dark hero${heroLoaded ? ' is-loaded' : ''}${heroTitleVisible ? ' is-title-visible' : ''}${heroNavVisible ? ' is-nav-visible' : ''}${heroDotVisible ? ' is-dot-visible' : ''}`}
        id="hero"
      >
        <div className="hero-top-utility">
          <span className="hero-identity meta-label">SIRAÇ GÖKTUĞ ŞİMŞEK · İSTANBUL</span>
          <div className="hero-utility-actions">
            <a href="#experience" className="hero-utility-btn hero-utility-nav meta-label">
              {tr ? 'DENEYİM' : 'EXPERIENCE'}
            </a>
            <a href="#projects" className="hero-utility-btn hero-utility-nav meta-label">
              {tr ? 'PROJELER' : 'PROJECTS'}
            </a>
            <button
              type="button"
              onClick={() => openArcade(null)}
              onMouseEnter={preloadArcade}
              className="hero-utility-btn hero-utility-nav meta-label"
            >
              ARCADE
            </button>
            <button
              type="button"
              onClick={toggleLanguage}
              className="hero-utility-btn meta-label"
              aria-label={tr ? 'Switch language to English' : 'Dili Türkçe yap'}
            >
              {tr ? 'EN' : 'TR'}
            </button>
            <a
              href={`${baseUrl}cv.pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="hero-utility-btn meta-label"
            >
              CV
            </a>
          </div>
        </div>

        <div className="portrait-wrap" data-ascii-target="portrait">
          <img
            src={import.meta.env.VITE_PROFILE_PHOTO_URL || 'https://files.catbox.moe/y8qlp8.jpg'}
            alt="Sıraç Göktuğ Şimşek — Game Developer & Software Engineer"
            className="portrait-img"
            width="340"
            height="340"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        </div>

        <div className="display-title about-title-top" aria-hidden="true">
          {tr ? 'HAKKIMDA' : 'ABOUT ME'}
        </div>

        <nav className="hero-nav" aria-label={tr ? 'Ana gezinme' : 'Primary navigation'}>
          <div className="hero-status meta-label">
            <span className="dot" aria-hidden="true" />
            <span>{tr ? 'İŞE & STAJA AÇIK' : 'AVAILABLE FOR WORK'}</span>
          </div>

          <div className="hero-nav-links">
            <a href="#about" className="scroll-cue meta-label" aria-label={tr ? 'Hakkımda bölümüne kaydır' : 'Scroll to About'}>
              <span>{tr ? 'KAYDIR' : 'SCROLL'}</span>
              <span className="scroll-cue-arrow" aria-hidden="true">↓</span>
            </a>
            <a href="#projects" className="hero-nav-link meta-label">
              {tr ? 'PROJELER' : 'PROJECTS'}
            </a>
            <a href="#contact" className="hero-nav-link meta-label">
              {tr ? 'E-POSTA' : 'EMAIL'}
            </a>
          </div>
        </nav>
      </header>

      <main>
        {/* ── ABOUT BAND ── */}
        <section
          className={`band band--ivory about${heroTitleVisible ? ' is-title-in' : ''}${visibleSections.has('about') ? ' is-visible' : ''}`}
          id="about"
          aria-labelledby="about-heading"
        >
          <h1 id="about-heading" className="display-title about-title-bottom">
            {tr ? 'HAKKIMDA' : 'ABOUT ME'}
          </h1>

          <div className="statement">
            {tr ? (
              <>
                <span className="statement-line-mask"><span className="statement-line">Unity 3D, masaüstü motorları ve</span></span>
                <span className="statement-line-mask"><span className="statement-line">etkileşimli sistemlere odaklanan</span></span>
                <span className="statement-line-mask"><span className="statement-line">Oyun &amp; Yazılım Geliştiricisi</span></span>
              </>
            ) : (
              <>
                <span className="statement-line-mask"><span className="statement-line">Game Developer &amp; Software Engineer</span></span>
                <span className="statement-line-mask"><span className="statement-line">with a focus on Unity 3D, desktop</span></span>
                <span className="statement-line-mask"><span className="statement-line">architectures and gameplay systems</span></span>
              </>
            )}
          </div>

          <div className="biography-block">
            <p className="biography">
              {tr
                ? 'İstanbul Kültür Üniversitesi Dijital Oyun Tasarımı öğrencisiyim. Unity ve C# tarafında fizik tabanlı karakter kontrolcüleri ve 3D oynanış mekanikleri kurarken; Electron, TypeScript ve React ile Nova Browser’ı, Swift ile native macOS araçları geliştiriyorum. Her arayüzde düşük gecikmeli tepki süresi ve sade mimariye odaklanıyorum.'
                : 'Digital Game Design student at Istanbul Kultur University. I build physics-driven 3D gameplay systems in Unity & C#, architect Nova Browser with Electron, React & TypeScript, and craft native Swift macOS utilities. Every project is engineered for low-latency feel and clean, maintainable architecture.'}
            </p>
            <div className="biography-meta meta-label">
              <span>Unity 3D</span>
              <span>C#</span>
              <span>URP</span>
              <span>TypeScript</span>
              <span>Electron</span>
              <span>React</span>
              <span>Swift</span>
              <span>Blender</span>
            </div>
          </div>
        </section>

        {/* ── EXPERIENCE BAND ── */}
        <section className={`band band--dark experience${visibleSections.has('experience') ? ' is-visible' : ''}`} id="experience" aria-labelledby="experience-heading">
          <div className="meta-row meta-label">
            <span>{tr ? 'DENEYİM' : 'EXPERIENCE'}</span>
            <span>2022 / 2026</span>
          </div>

          <div className="section-title-wrap">
            <h2 id="experience-heading" className="display-title title-mask">
              <span className="title-reveal">{tr ? 'DENEYİM' : 'EXPERIENCE'}</span>
            </h2>
          </div>

          <div className="experience-list">
            {experienceEntries.map((entry) => (
              <article key={entry.role} className="experience-entry">
                <h3 className="experience-role meta-label">
                  {entry.role}
                  <span className="experience-period">{entry.period}</span>
                </h3>
                <div className="experience-copy">
                  {entry.paragraphs.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* ── EDUCATION BAND ── */}
        <section className={`band band--ivory education${visibleSections.has('education') ? ' is-visible' : ''}`} id="education" aria-labelledby="education-heading">
          <div className="meta-row meta-label">
            <span>{tr ? 'EĞİTİM' : 'EDUCATION'}</span>
            <span>2020 / 2026</span>
          </div>

          <div className="section-title-wrap">
            <h2 id="education-heading" className="display-title title-mask">
              <span className="title-reveal">{tr ? 'EĞİTİM' : 'EDUCATION'}</span>
            </h2>
          </div>

          <div className="education-list">
            <article className="degree-row">
              <div className="degree-rule" aria-hidden="true" />
              <h3 className="degree-title">
                {tr ? (
                  <>Dijital Oyun<br />Tasarımı</>
                ) : (
                  <>B.Sc. Digital<br />Game Design</>
                )}
              </h3>
              <div className="degree-details">
                <div className="degree-school">
                  {tr ? 'İstanbul Kültür Üniversitesi' : 'Istanbul Kultur University'}
                </div>
                <div>{tr ? '2025 – Günümüz' : '2025 – Present'}</div>
                <p className="degree-summary">{t('timeline_event_3_desc')}</p>
                <a href="#projects" className="read-more">
                  {tr ? 'Projeleri incele' : 'Explore projects'}
                </a>
              </div>
            </article>

            <article className="degree-row">
              <div className="degree-rule" aria-hidden="true" />
              <h3 className="degree-title">
                {tr ? (
                  <>Fen &amp;<br />Matematik</>
                ) : (
                  <>Science &amp;<br />Mathematics</>
                )}
              </h3>
              <div className="degree-details">
                <div className="degree-school">
                  {tr ? 'Lise Eğitimi · Sayısal Alan' : 'High School Education'}
                </div>
                <div>2020 – 2024</div>
                <p className="degree-summary">{t('timeline_event_1_desc')}</p>
              </div>
            </article>
          </div>
        </section>

        {/* ── PROJECTS & ACTIVITY BAND ── */}
        <section className={`band band--dark projects${visibleSections.has('projects') ? ' is-visible' : ''}`} id="projects" aria-labelledby="projects-heading">
          <div className="meta-row meta-label">
            <span>{tr ? 'SEÇİLİ İŞLER' : 'SELECTED PROJECTS'}</span>
            <span>2024 / 2026</span>
          </div>

          <div className="section-title-wrap">
            <h2 id="projects-heading" className="display-title title-mask">
              <span className="title-reveal">{tr ? 'PROJELER' : 'PROJECTS'}</span>
            </h2>
          </div>

          <div className="projects-list">
            {projects.map((project, idx) => (
              <div key={project.id} className="project-item">
                <div className="project-rule" aria-hidden="true" />
                <details className="project-details-el" open={idx === 1}>
                  <summary className="project-row">
                    <span className="project-cat meta-label">{project.category}</span>
                    <span className="project-name">{project.name}</span>
                    <span className="project-index">
                      <span>{project.index}</span>
                      <span className="project-toggle-plus" aria-hidden="true">+</span>
                    </span>
                  </summary>

                  <div className="project-panel">
                    {project.isNova && (
                      <>
                        <div className="project-panel-tabs" role="tablist" aria-label="Nova Browser views">
                          {NOVA_VIEWS.map((view, vIdx) => (
                            <button
                              key={view.id}
                              type="button"
                              role="tab"
                              aria-selected={novaViewIdx === vIdx}
                              onClick={() => setNovaViewIdx(vIdx)}
                              className={`project-panel-tab${novaViewIdx === vIdx ? ' is-active' : ''}`}
                            >
                              {tr ? view.trLabel : view.enLabel}
                            </button>
                          ))}
                        </div>
                        <div className="project-panel-media">
                          <img
                            src={`${baseUrl}assets/nova/${currentNova.image}`}
                            alt={tr ? currentNova.trAlt : currentNova.enAlt}
                            width="1440"
                            height="900"
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                      </>
                    )}

                    {project.image && (
                      <div className="project-panel-media">
                        <img
                          src={project.image}
                          alt={project.name}
                          width={project.imageWidth}
                          height={project.imageHeight}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                    )}

                    <p className="project-panel-desc">{project.description}</p>

                    <div className="project-panel-footer">
                      <span className="project-panel-stack">{project.stack}</span>
                      <div className="project-panel-links">
                        {project.links.map((link) => (
                          <a
                            key={link.url}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="project-action-link"
                          >
                            <span>{link.label}</span>
                            <ArrowUpRight size={16} aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                </details>
              </div>
            ))}

            {/* 06 · Interactive Arcade Launcher Row */}
            <div className="project-item" id="arcade">
              <div className="project-rule" aria-hidden="true" />
              <button
                type="button"
                className="project-row"
                style={{ width: '100%', textAlign: 'left' }}
                onClick={() => openArcade(null)}
                onMouseEnter={preloadArcade}
              >
                <span className="project-cat meta-label">WASM &amp; WEBGL · 62 {tr ? 'OYUN' : 'GAMES'}</span>
                <span className="project-name">{t('arcade_title')}</span>
                <span className="project-index">
                  <span>06</span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>

          {/* Open-Source Activity Heatmap */}
          <div id="github-activity" className="activity-band-wrap">
            <GitHubCommitHistory />
          </div>
        </section>
      </main>

      {/* ── CONTACT & FOOTER BAND ── */}
      <footer className={`band band--ivory contact${visibleSections.has('contact') ? ' is-visible' : ''}`} id="contact" aria-labelledby="contact-heading">
        <h2 id="contact-heading" className="contact-title title-mask">
          <span className="title-reveal">{tr ? 'İLETİŞİM' : 'CONTACT'}</span>
        </h2>

        <div className="contact-details">
          <div className="contact-left">
            <div className="contact-role">
              <span className="dot" aria-hidden="true" />
              <span>{tr ? 'Oyun Geliştirici / Yazılım Mühendisi' : 'Game Developer / Software Engineer'}</span>
            </div>
            <div className="contact-location">İstanbul · Remote / Hybrid</div>
            <a href="mailto:sgoktug34@gmail.com" className="contact-email">
              sgoktug34@gmail.com
            </a>
          </div>

          <div className="contact-right">
            <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className="contact-link">
              LinkedIn
            </a>
            <a href="https://github.com/unitybtw" target="_blank" rel="noopener noreferrer" className="contact-link">
              GitHub
            </a>
            <a href="https://unitybtw.itch.io" target="_blank" rel="noopener noreferrer" className="contact-link">
              Itch.io
            </a>
            <a href={`${baseUrl}cv.pdf`} target="_blank" rel="noopener noreferrer" className="contact-link">
              CV (PDF)
            </a>
            <button
              type="button"
              onClick={() => openArcade(null)}
              onMouseEnter={preloadArcade}
              className="contact-link"
            >
              Arcade (62)
            </button>
          </div>

          <div className="contact-form-wrap">
            <form onSubmit={handleFormSubmit} className="editorial-form">
              <div className="editorial-field">
                <label htmlFor="name" className="meta-label">{t('form_name')}</label>
                <input
                  type="text"
                  id="name"
                  name="name"
                  autoComplete="name"
                  value={formState.name}
                  onChange={handleFormChange}
                  placeholder={t('form_placeholder_name')}
                  required
                  disabled={submitStatus === 'sending'}
                />
              </div>
              <div className="editorial-field">
                <label htmlFor="email" className="meta-label">{t('form_email')}</label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  autoComplete="email"
                  value={formState.email}
                  onChange={handleFormChange}
                  placeholder={t('form_placeholder_email')}
                  required
                  disabled={submitStatus === 'sending'}
                />
              </div>
              <div className="editorial-field">
                <label htmlFor="message" className="meta-label">{t('form_message')}</label>
                <textarea
                  id="message"
                  name="message"
                  rows={3}
                  value={formState.message}
                  onChange={handleFormChange}
                  placeholder={t('form_placeholder_message')}
                  required
                  disabled={submitStatus === 'sending'}
                />
              </div>

              {submitStatus === 'success' && (
                <div className="editorial-form-status" role="status">
                  {t('form_success')}
                </div>
              )}
              {submitStatus === 'error' && (
                <div className="editorial-form-status is-error" role="alert">
                  {t('form_error')}
                </div>
              )}

              <button
                data-sirac-submit
                type="submit"
                className="editorial-submit-btn"
                disabled={submitStatus === 'sending'}
              >
                {submitStatus === 'sending' ? t('form_sending') : t('form_submit')}
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>

        <div className="footer-strip">
          <span>Sıraç Göktuğ Şimşek</span>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </footer>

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
    </MotionConfig>
  );
}

export default App;
