import React, { useRef, useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Home, User, FolderGit2, Activity, Gamepad2, Mail, Sun, Moon, Download } from "lucide-react";

export interface TabItem {
  id: string;
  href: string;
  label: string;
  icon?: React.ReactNode;
}

export interface Position {
  left: number;
  width: number;
  opacity: number;
}

export interface SlideTabsProps {
  items?: TabItem[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  className?: string;
  showIcons?: boolean;
  variant?: "portfolio" | "monochrome";
}

// Siraç'ın Portföyü için Varsayılan Bölüm Sekmeleri
export const DEFAULT_PORTFOLIO_TABS: TabItem[] = [
  { id: "hero", href: "#hero", label: "Giriş", icon: <Home size={14} /> },
  { id: "about", href: "#about", label: "Hakkımda", icon: <User size={14} /> },
  { id: "projects", href: "#projects", label: "Projeler", icon: <FolderGit2 size={14} /> },
  { id: "github-activity", href: "#github-activity", label: "Katkılar", icon: <Activity size={14} /> },
  { id: "arcade", href: "#arcade", label: "Arcade", icon: <Gamepad2 size={14} /> },
  { id: "contact", href: "#contact", label: "İletişim", icon: <Mail size={14} /> },
];

export const SlideTabs: React.FC<SlideTabsProps> = ({
  items = DEFAULT_PORTFOLIO_TABS,
  activeId,
  onSelect,
  className = "",
  showIcons = true,
  variant = "portfolio",
}) => {
  const [position, setPosition] = useState<Position>({
    left: 0,
    width: 0,
    opacity: 0,
  });

  const tabRefs = useRef<{ [key: string]: HTMLLIElement | null }>({});

  const updatePositionToActive = () => {
    if (activeId && tabRefs.current[activeId]) {
      const activeEl = tabRefs.current[activeId];
      if (activeEl) {
        const { width } = activeEl.getBoundingClientRect();
        setPosition({
          left: activeEl.offsetLeft,
          width,
          opacity: 1,
        });
        return;
      }
    }
    setPosition((prev) => ({ ...prev, opacity: 0 }));
  };

  useEffect(() => {
    updatePositionToActive();
  }, [activeId, items]);

  useEffect(() => {
    const handleResize = () => updatePositionToActive();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [activeId, items]);

  const handleTabClick = (item: TabItem) => {
    // Let the app's shared anchor handler align after lazy content settles.
    onSelect?.(item.id);
  };

  // 1. Monochrome (Orijinal mix-blend-difference stili)
  if (variant === "monochrome") {
    return (
      <ul
        onMouseLeave={updatePositionToActive}
        className={`relative mx-auto flex w-fit rounded-md border-2 border-black bg-white p-1 ${className}`}
      >
        {items.map((tab) => (
          <li
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            onMouseEnter={() => {
              const el = tabRefs.current[tab.id];
              if (!el) return;
              const { width } = el.getBoundingClientRect();
              setPosition({ left: el.offsetLeft, width, opacity: 1 });
            }}
            className="relative z-10 block cursor-pointer px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white mix-blend-difference md:px-5 md:py-2.5 md:text-sm"
          >
            <a
              href={tab.href}
              onClick={() => handleTabClick(tab)}
              className="inline-flex items-center gap-1.5 text-inherit no-underline"
            >
              {showIcons && tab.icon}
              <span>{tab.label}</span>
            </a>
          </li>
        ))}
        <motion.li
          animate={position}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          className="absolute z-0 h-7 rounded-md bg-black md:h-10"
        />
      </ul>
    );
  }

  // 2. Portfolio Stili (Temaya duyarlı cam dock)
  return (
    <ul
      onMouseLeave={updatePositionToActive}
      className={`slide-tabs-list ${className}`}
    >
      {items.map((tab) => {
        const isActive = activeId === tab.id;
        return (
          <li
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            onMouseEnter={() => {
              const el = tabRefs.current[tab.id];
              if (!el) return;
              const { width } = el.getBoundingClientRect();
              setPosition({ left: el.offsetLeft, width, opacity: 1 });
            }}
            style={{ position: "relative", zIndex: 10 }}
          >
            <a
              href={tab.href}
              onClick={() => handleTabClick(tab)}
              className={`slide-tab-link ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? "location" : undefined}
            >
              {showIcons && <span className="slide-tab-icon" style={{ opacity: 0.85, display: "flex" }}>{tab.icon}</span>}
              <span className="slide-tab-label">{tab.label}</span>
            </a>
          </li>
        );
      })}

      {/* Kayar İmleç (Pill Cursor) */}
      <motion.li
        animate={position}
        transition={{ type: "spring", stiffness: 440, damping: 33 }}
        className="slide-tab-cursor-pill"
      />
    </ul>
  );
};

// ── Siraç'ın Portföyü için Tam Donanımlı Floating Slide Navbar ──────────
export interface SlideNavbarProps {
  activeSection?: string | null;
  theme?: "light" | "dark";
  onToggleTheme?: (e: React.MouseEvent) => void;
  lang?: "tr" | "en";
  onToggleLang?: () => void;
}

export const SlideNavbar: React.FC<SlideNavbarProps> = ({
  activeSection,
  theme = "light",
  onToggleTheme,
  lang = "tr",
  onToggleLang,
}) => {
  const tabs: TabItem[] = [
    { id: "hero", href: "#hero", label: lang === "tr" ? "Giriş" : "Home", icon: <Home size={15} /> },
    { id: "about", href: "#about", label: lang === "tr" ? "Hakkımda" : "About", icon: <User size={15} /> },
    { id: "projects", href: "#projects", label: lang === "tr" ? "Projeler" : "Projects", icon: <FolderGit2 size={15} /> },
    { id: "github-activity", href: "#github-activity", label: lang === "tr" ? "Katkılar" : "Activity", icon: <Activity size={15} /> },
    { id: "arcade", href: "#arcade", label: "Arcade", icon: <Gamepad2 size={15} /> },
    { id: "contact", href: "#contact", label: lang === "tr" ? "İletişim" : "Contact", icon: <Mail size={15} /> },
  ];

  const currentTabId = activeSection || "hero";

  return (
    <>
      {/* ── Desktop Floating Dock (>= 769px) ── */}
      <motion.header
        className="slide-navbar-root"
        initial={false}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 240, damping: 24, delay: 0.08 }}
        aria-label="Primary Navigation"
      >
        <div className="slide-navbar-dock" data-ascii-target="navbar">
          {/* Orta Kayar Sekmeler (SlideTabs) */}
          <SlideTabs items={tabs} activeId={activeSection} />

          {/* Sağ Hızlı Butonlar: 3 Hızlı Buton (TR/EN, Tema, CV) */}
          <motion.div
            className="slide-controls-cluster"
            initial={false}
            animate="visible"
            variants={{
              hidden: { opacity: 0 },
              visible: {
                opacity: 1,
                transition: {
                  staggerChildren: 0.08,
                  delayChildren: 0.15,
                },
              },
            }}
          >
            {/* 1. Dil Butonu (TR / EN) */}
            {onToggleLang && (
              <motion.button
                variants={{
                  hidden: { opacity: 0, x: -16, scale: 0.8 },
                  visible: {
                    opacity: 1,
                    x: 0,
                    scale: 1,
                    transition: { type: "spring", stiffness: 400, damping: 25 },
                  },
                }}
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.92 }}
                onClick={onToggleLang}
                className="slide-circle-btn"
                title={lang === "tr" ? "Switch to English" : "Türkçe'ye Geç"}
                aria-label="Toggle language"
                style={{ overflow: "hidden", position: "relative" }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={lang}
                    initial={{ y: 10, opacity: 0, rotateX: -60 }}
                    animate={{ y: 0, opacity: 1, rotateX: 0 }}
                    exit={{ y: -10, opacity: 0, rotateX: 60 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    style={{ display: "inline-block", transformOrigin: "center" }}
                  >
                    {lang === "tr" ? "EN" : "TR"}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            )}

            {/* 2. Tema Butonu (Karanlık / Aydınlık Mod) */}
            {onToggleTheme && (
              <motion.button
                variants={{
                  hidden: { opacity: 0, x: -16, scale: 0.8 },
                  visible: {
                    opacity: 1,
                    x: 0,
                    scale: 1,
                    transition: { type: "spring", stiffness: 400, damping: 25 },
                  },
                }}
                whileHover={{ scale: 1.12 }}
                whileTap={{ scale: 0.92 }}
                onClick={onToggleTheme}
                className="slide-circle-btn"
                title={theme === "light" ? (lang === "tr" ? "Karanlık Mod" : "Dark Mode") : (lang === "tr" ? "Aydınlık Mod" : "Light Mode")}
                aria-label="Toggle theme"
              >
                {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
              </motion.button>
            )}

            {/* 3. CV İndir Butonu */}
            <motion.a
              variants={{
                hidden: { opacity: 0, x: -16, scale: 0.8 },
                visible: {
                  opacity: 1,
                  x: 0,
                  scale: 1,
                  transition: { type: "spring", stiffness: 400, damping: 25 },
                },
              }}
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.92 }}
              href={`${import.meta.env.BASE_URL}cv.pdf`}
              target="_blank"
              rel="noopener noreferrer"
              title={lang === "tr" ? "CV İndir (PDF)" : "Download CV (PDF)"}
              className="slide-circle-btn slide-cv-circle"
              aria-label="Download CV"
            >
              <Download size={14} />
            </motion.a>
          </motion.div>
        </div>
      </motion.header>

      {/* ── Mobile Compact Top Utility Header (< 769px) ── */}
      <header className="mobile-nav-header" data-ascii-target="navbar">
        <a href="#hero" className="mobile-brand">
          <span className="mobile-brand-dot" aria-hidden="true" />
          <span className="mobile-brand-title">SİRAÇ ŞİMŞEK</span>
        </a>

        <div className="mobile-nav-controls">
          {onToggleLang && (
            <button
              type="button"
              onClick={onToggleLang}
              className="mobile-action-pill"
              title={lang === "tr" ? "Switch to English" : "Türkçe'ye Geç"}
              aria-label={lang === "tr" ? "Switch language to English" : "Dili Türkçe yap"}
            >
              {lang === "tr" ? "EN" : "TR"}
            </button>
          )}

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              className="mobile-action-icon-btn"
              title={theme === "light" ? (lang === "tr" ? "Karanlık Mod" : "Dark Mode") : (lang === "tr" ? "Aydınlık Mod" : "Light Mode")}
              aria-label={theme === "light" ? "Dark Mode" : "Light Mode"}
            >
              {theme === "light" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
            </button>
          )}

          <a
            href={`${import.meta.env.BASE_URL}cv.pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-action-cv-btn"
            title={lang === "tr" ? "CV İndir (PDF)" : "Download CV (PDF)"}
            aria-label={lang === "tr" ? "CV İndir" : "Download CV"}
          >
            <Download size={14} aria-hidden="true" />
            <span>CV</span>
          </a>
        </div>
      </header>

      {/* ── Mobile Floating Bottom Dock Bar (< 769px) ── */}
      <nav
        className="mobile-bottom-dock"
        aria-label={lang === "tr" ? "Mobil gezinme" : "Mobile navigation"}
      >
        <ul className="mobile-bottom-dock-list">
          {tabs.map((tab) => {
            const isActive = currentTabId === tab.id;
            return (
              <li key={tab.id} className="mobile-bottom-dock-slot">
                <a
                  href={tab.href}
                  className={`mobile-dock-item ${isActive ? "is-active" : ""}`}
                  aria-current={isActive ? "location" : undefined}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobile-dock-active-pill"
                      className="mobile-dock-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 36 }}
                    />
                  )}
                  <span className="mobile-dock-icon" aria-hidden="true">
                    {tab.icon}
                  </span>
                  <span className="mobile-dock-label">{tab.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
};

export default SlideTabs;
