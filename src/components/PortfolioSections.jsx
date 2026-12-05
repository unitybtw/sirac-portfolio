import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Gamepad2, Code2, Box, Github, Linkedin, MapPin, GraduationCap } from 'lucide-react';
import { LINKEDIN_URL } from '../i18n';

export function SectionHeading({ index, title, subtitle, id }) {
  return (
    <header className="portfolio-section-heading" data-motion>
      <span className="portfolio-index">{index}</span>
      <div>
        <h2 id={id} className="section-title">{title}</h2>
        <p className="section-subtitle">{subtitle}</p>
      </div>
    </header>
  );
}

export function AboutSection() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  return (
    <section id="about" className="portfolio-section">
      <SectionHeading index="01" title={t('about_title')} subtitle={t('about_subtitle')} />
      <div className="about-editorial">
        <div className="about-intro" data-motion>
          <h3>
            {tr
              ? 'Oyun hissinden, günlük masaüstü yazılımlarına.'
              : 'Bridging real-time gameplay mechanics with desktop tooling.'}
          </h3>
          <a href="#contact" className="portfolio-text-link">
            {tr ? 'İletişime geç' : 'Get in touch'} <ArrowUpRight size={17} />
          </a>
        </div>
        <div className="about-narrative" data-motion data-motion-order="1">
          <p>
            {tr
              ? 'Karakter kontrolcülerinden masaüstü arayüzlerine kadar hem akıcı tepki süresine hem de temiz mimariye odaklanıyorum. Unity C# tarafında fizik tabanlı mekanikler kurarken; masaüstünde çoklu süreç izolasyonu ve yerel donanım hızlandırması üzerine çalışıyorum.'
              : 'From physics-driven Unity character controllers in C# to multi-process Electron architectures, I care about low-latency feel and maintainable code. Every interface is built to stay responsive without visual noise.'}
          </p>
          <p>
            {tr
              ? 'Açık kaynaklı tarayıcı mimarilerini, Swift ile yazılmış native macOS araçlarını ve tarayıcı portlarını @unitybtw hesabımda paylaşıyorum.'
              : 'I maintain my open-source browser work, native Swift macOS utilities, and playable 3D projects publicly under @unitybtw.'}
          </p>
        </div>
      </div>
      <dl className="about-facts" data-motion data-motion-order="2">
        <div>
          <dt><GraduationCap size={16} />{t('about_stat_1')}</dt>
          <dd>{t('about_stat_1_val')}</dd>
        </div>
        <div>
          <dt><Code2 size={16} />{t('about_stat_2')}</dt>
          <dd>{t('about_stat_2_val')}</dd>
        </div>
        <div>
          <dt><MapPin size={16} />{tr ? 'Konum & çalışma' : 'Location'}</dt>
          <dd>İstanbul · Remote / Hybrid</dd>
        </div>
      </dl>
    </section>
  );
}

export function SkillsSection() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const groups = [
    { icon: Gamepad2, title: t('skill_cat_engines'), items: ['Unity 3D', 'C# Gameplay', 'URP / HDRP'], desc: t('skill_unity_desc') },
    { icon: Code2, title: t('skill_cat_languages'), items: ['TypeScript', 'Electron', 'React'], desc: t('skill_languages_desc') },
    { icon: Box, title: t('skill_cat_tools'), items: ['Blender', 'Git & GitHub', 'Vite / Node.js'], desc: t('skill_blender_desc') },
  ];
  return (
    <section id="skills" className="portfolio-section">
      <SectionHeading
        index="02"
        title={t('skills_title')}
        subtitle={tr ? 'Üretimde aktif kullandığım motorlar, diller ve araçlar.' : 'Engines, languages, and workflows used across shipped work.'}
      />
      <div className="capability-grid">
        {groups.map((group, index) => {
          const { icon: Icon, title, items, desc } = group;
          return (
            <article className="capability" key={title} data-motion data-motion-order={index}>
              <div className="capability-top">
                <Icon size={22} strokeWidth={1.6} />
                <span>0{index + 1}</span>
              </div>
              <h3>{title}</h3>
              <p>{desc}</p>
              <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function ProjectsSection() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const projects = [
    {
      id: 'amir',
      title: t('games.amir_title'),
      description: t('games.amir_desc'),
      type: tr ? 'IKU Halloween Jam ’26 · Windows' : 'IKU Halloween Jam ’26 · Windows',
      stack: 'Unity · C# · URP · Analog Camera',
      url: 'https://unitybtw.itch.io/amir',
      link: tr ? 'Oyunu incele' : 'View on itch.io',
      image: `${import.meta.env.BASE_URL}assets/amir.webp`,
      imageWidth: 1376,
      imageHeight: 753,
    },
    {
      id: 'masks',
      title: t('games.m_title'),
      description: t('games.m_desc'),
      type: tr ? 'Yayınlanmış oyun' : 'Released game',
      stack: 'Unity · C# · URP · Blender',
      url: 'https://unitybtw.itch.io/legend-of-the-three-masks',
      link: tr ? 'Oyunu incele' : 'Explore game',
      image: `${import.meta.env.BASE_URL}assets/masks.webp`,
      imageWidth: 1376,
      imageHeight: 768,
    },
    {
      id: 'signal',
      title: t('games.signal_title'),
      description: t('games.signal_desc'),
      type: tr ? 'macOS · Açık kaynak' : 'macOS · Open source',
      stack: 'Swift · SwiftUI · Core Audio',
      url: 'https://github.com/unitybtw/Signal-macOS',
      link: tr ? 'Kaynak kodu' : 'View source',
      icon: Code2,
    },
    {
      id: 'aether',
      title: t('games.aether_title'),
      description: t('games.aether_desc'),
      type: tr ? 'Masaüstü aracı · Açık kaynak' : 'Desktop utility · Open source',
      stack: 'Swift · Vision API · AppKit',
      url: 'https://github.com/unitybtw/aether-command',
      link: tr ? 'Kaynak kodu' : 'View source',
      icon: Box,
    },
  ];
  return (
    <section id="other-projects" className="portfolio-section">
      <SectionHeading index="04" title={t('archives_title')} subtitle={t('archives_subtitle')} />
      <div className="selected-work">
        {projects.map(({ id, title, description, type, stack, url, link, image, imageWidth, imageHeight, icon: Icon }, index) => (
          <article key={id} className={`work-row ${image ? 'work-row-featured' : ''}`} data-motion data-motion-order={index === 3 ? 1 : 0}>
            {image && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="work-image-link" aria-label={title}>
                <img src={image} alt={title} loading="lazy" decoding="async" width={imageWidth} height={imageHeight} />
              </a>
            )}
            <div className="work-copy">
              <div className="work-meta">
                <span>0{index + 1}</span>
                <span>{type}</span>
                {Icon && <Icon size={17} />}
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
              <div className="work-bottom">
                <span className="work-stack">{stack}</span>
                <a href={url} target="_blank" rel="noopener noreferrer" className="portfolio-text-link">
                  {link}<ArrowUpRight size={17} />
                </a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function ContactIntro() {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  return (
    <div className="contact-info contact-editorial">
      <span className="portfolio-eyebrow" data-motion>
        {tr ? 'İLETİŞİM' : 'CONTACT'}
      </span>
      <h2 className="section-title">
        {tr ? 'Birlikte çalışalım.' : 'Get in touch.'}
      </h2>
      <p className="contact-subtitle">{t('footer_subtitle')}</p>
      <a className="contact-email" href="mailto:sgoktug34@gmail.com">
        sgoktug34@gmail.com <ArrowUpRight size={20} />
      </a>
      <div className="contact-social-links">
        <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer"><Linkedin size={16} />LinkedIn</a>
        <a href="https://github.com/unitybtw" target="_blank" rel="noopener noreferrer"><Github size={16} />GitHub</a>
        <a href="https://unitybtw.itch.io" target="_blank" rel="noopener noreferrer"><Gamepad2 size={16} />Itch.io</a>
      </div>
      <div className="contact-availability">
        <span className="availability-dot" />
        <span>
          {t('about_stat_4_val')}
          <small>İstanbul · Remote / Hybrid</small>
        </span>
      </div>
    </div>
  );
}
