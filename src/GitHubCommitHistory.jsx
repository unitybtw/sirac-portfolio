import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Github, Pause, Play, RotateCcw } from 'lucide-react';
import GitHubCommitCrew from './components/GitHubCommitCrew';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const COLOR_LEVELS = {
  light: ['rgba(9, 9, 11, 0.06)', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
  dark: ['rgba(255, 255, 255, 0.07)', '#0e4429', '#006d32', '#26a641', '#39d353'],
};

const THIS_YEAR = new Date().getFullYear();
const YEARS = [0, 1, 2].map((back) => String(THIS_YEAR - back));

export default function GitHubCommitHistory() {
  const { i18n } = useTranslation();
  const isTr = i18n.language.startsWith('tr');
  const [selectedYear, setSelectedYear] = useState('last');
  const [allData, setAllData] = useState(null);
  const [hoveredDay, setHoveredDay] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [crewInView, setCrewInView] = useState(false);
  const [crewRunId, setCrewRunId] = useState(0);
  const [crewPaused, setCrewPaused] = useState(false);
  const [crewDone, setCrewDone] = useState(false);
  const [deliveredDates, setDeliveredDates] = useState(() => new Set());
  const containerRef = useRef(null);
  const sectionRef = useRef(null);

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Trigger Mini Sıraç commit delivery when section enters viewport
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || reducedMotion || !('IntersectionObserver' in window)) {
      setCrewInView(true);
      return undefined;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setCrewInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [reducedMotion]);

  // Detect theme from html element
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const checkDark = () => setIsDark(document.documentElement.classList.contains('dark'));
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // The section is near the end of the page: fetch nothing for it until the visitor gets close
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !('IntersectionObserver' in window)) {
      setNear(true);
      return undefined;
    }
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setNear(true);
        obs.disconnect();
      }
    }, { rootMargin: '1200px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Load cached contribution data asynchronously so it stays out of the critical initial JS bundle
  useEffect(() => {
    if (!near) return undefined;
    let mounted = true;
    const ctrl = new AbortController();

    import('./data/githubContributions.json')
      .then((mod) => {
        if (mounted) setAllData((prev) => prev || mod.default);
      })
      .catch(() => {});

    async function refreshLive() {
      try {
        const results = await Promise.all(
          ['last', YEARS[0], YEARS[1]].map( // older years are over: the bundled copy is final
          async (y) => {
            try {
              const res = await fetch(`https://github-contributions-api.jogruber.de/v4/unitybtw?y=${y}`, { signal: ctrl.signal });
              if (res.ok) return [y, await res.json()];
            } catch { /* fallback to local JSON */ }
            return null;
          })
        );
        const fetched = Object.fromEntries(results.filter(Boolean));
        if (mounted && Object.keys(fetched).length > 0) {
          setAllData((prev) => ({ ...(prev || {}), ...fetched }));
        }
      } catch { /* silent */ }
    }

    const schedule = window.requestIdleCallback || ((cb) => setTimeout(cb, 1200));
    const cancelSchedule = window.cancelIdleCallback || clearTimeout;
    const handle = schedule(refreshLive, { timeout: 1500 });
    return () => {
      mounted = false;
      ctrl.abort();
      cancelSchedule(handle);
    };
  }, [near]);

  const currentYearData = useMemo(
    () => (allData ? (allData[selectedYear] || allData.last || {}) : {}),
    [allData, selectedYear]
  );
  const contributions = useMemo(() => currentYearData.contributions || [], [currentYearData]);

  const { totalCount, activeDaysCount, peakCount } = useMemo(() => {
    let active = 0;
    let peak = 0;
    let sum = 0;
    for (const day of contributions) {
      if (day.count > 0) active += 1;
      if (day.count > peak) peak = day.count;
      sum += day.count;
    }
    const resolvedTotal = !allData
      ? (selectedYear === 'last' ? 3101 : 0)
      : selectedYear === 'last'
        ? (currentYearData.total?.lastYear || sum)
        : (currentYearData.total?.[selectedYear] || sum);
    return { totalCount: resolvedTotal, activeDaysCount: active, peakCount: peak };
  }, [allData, currentYearData, selectedYear, contributions]);

  const { weeks, monthLabels } = useMemo(() => {
    if (!contributions.length) return { weeks: [], monthLabels: [] };
    const wList = [];
    let currentWeek = [];
    const sorted = [...contributions].sort((a, b) => new Date(a.date) - new Date(b.date));
    const firstDayOfWeek = new Date(`${sorted[0].date}T00:00:00Z`).getUTCDay();
    for (let i = 0; i < firstDayOfWeek; i++) currentWeek.push(null);

    for (const day of sorted) {
      const d = new Date(`${day.date}T00:00:00Z`);
      const dayOfWeek = d.getUTCDay();
      if (dayOfWeek === 0 && currentWeek.length > 0) {
        wList.push(currentWeek);
        currentWeek = [];
      }
      currentWeek.push({ ...day, month: d.getUTCMonth() });
    }
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) currentWeek.push(null);
      wList.push(currentWeek);
    }

    let prevMonth = -1;
    const mLabels = [];
    wList.forEach((week, wIdx) => {
      const validDay = week.find((d) => d !== null);
      if (validDay && validDay.month !== prevMonth) {
        prevMonth = validDay.month;
        mLabels.push({ colIndex: wIdx, name: MONTH_NAMES[validDay.month] });
      }
    });
    return { weeks: wList, monthLabels: mLabels };
  }, [contributions]);

  const gridWidth = Math.max(720, weeks.length * 14 + 32);

  // Pick up to 12 evenly distributed high-activity green cells for the Mini Sıraç crew to carry in
  const deliveryTargets = useMemo(() => {
    if (!weeks.length) return [];
    const candidates = [];
    weeks.forEach((week, colIdx) => {
      week.forEach((day, rowIdx) => {
        if (day && day.level >= 2) {
          candidates.push({
            date: day.date,
            level: day.level,
            x: 30 + colIdx * 14,
            y: 18 + rowIdx * 14,
          });
        }
      });
    });
    const pool = candidates.length >= 6
      ? candidates
      : weeks.flatMap((week, colIdx) =>
          week
            .map((day, rowIdx) => (day && day.level >= 1 ? { date: day.date, level: day.level, x: 30 + colIdx * 14, y: 18 + rowIdx * 14 } : null))
            .filter(Boolean)
        );
    if (!pool.length) return [];
    const count = Math.min(12, pool.length);
    const picked = [];
    for (let i = 0; i < count; i += 1) {
      const idx = Math.min(pool.length - 1, Math.floor((i * (pool.length - 1)) / Math.max(1, count - 1)));
      picked.push(pool[idx]);
    }
    return picked;
  }, [weeks]);

  const targetDateSet = useMemo(() => new Set(deliveryTargets.map((t) => t.date)), [deliveryTargets]);

  const handleDeliver = useCallback((date) => {
    setDeliveredDates((prev) => {
      if (prev.has(date)) return prev;
      const next = new Set(prev);
      next.add(date);
      return next;
    });
  }, []);

  const handleCrewComplete = useCallback(() => {
    setCrewDone(true);
    setCrewPaused(false);
  }, []);

  const handleYearChange = (y) => {
    setSelectedYear(y);
    setDeliveredDates(new Set());
    setCrewDone(false);
    setCrewPaused(false);
    setCrewRunId((id) => id + 1);
  };

  const handleCrewControl = () => {
    if (crewDone) {
      setDeliveredDates(new Set());
      setCrewDone(false);
      setCrewPaused(false);
      setCrewRunId((id) => id + 1);
      return;
    }
    setCrewPaused((p) => !p);
  };

  useEffect(() => {
    const chart = containerRef.current;
    if (chart && weeks.length && window.matchMedia('(max-width: 820px)').matches) {
      chart.scrollLeft = chart.scrollWidth - chart.clientWidth;
    }
  }, [selectedYear, weeks.length]);

  const palette = isDark ? COLOR_LEVELS.dark : COLOR_LEVELS.light;

  const dayByDate = useMemo(() => {
    const map = new Map();
    for (const d of contributions) map.set(d.date, d);
    return map;
  }, [contributions]);

  const showCellTooltip = (el) => {
    const day = dayByDate.get(el.dataset.date);
    if (!day) return;
    const rect = el.getBoundingClientRect();
    const parentRect = containerRef.current?.getBoundingClientRect();
    const scrollLeft = containerRef.current?.scrollLeft || 0;
    if (parentRect) {
      setTooltipPos({
        x: rect.left - parentRect.left + scrollLeft + rect.width / 2,
        y: rect.top - parentRect.top - 10,
      });
    }
    setHoveredDay((prev) => (prev?.date === day.date ? prev : day));
  };

  const hoverRaf = useRef(0);
  const handleGridOver = (e) => {
    const t = e.target?.closest?.('.gh-day');
    if (!t || !t.dataset.date) return;
    if (hoverRaf.current) return;
    hoverRaf.current = requestAnimationFrame(() => {
      hoverRaf.current = 0;
      showCellTooltip(t);
    });
  };
  const handleGridTap = (e) => {
    const t = e.target?.closest?.('.gh-day');
    if (!t || !t.dataset.date) {
      setHoveredDay(null);
      return;
    }
    showCellTooltip(t);
  };
  const handleGridOut = (e) => {
    if (e.target?.closest?.('.gh-day')) setHoveredDay(null);
  };
  useEffect(() => () => { if (hoverRaf.current) cancelAnimationFrame(hoverRaf.current); }, []);

  const formatTooltipDate = (dateStr) => {
    try {
      return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(isTr ? 'tr-TR' : 'en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div ref={sectionRef} className="gh-activity-wrapper">
      <header className="portfolio-section-heading" data-motion>
        <span className="portfolio-index">06</span>
        <div className="gh-section-header">
          <div>
            <h2 className="section-title">{isTr ? 'Açık Kaynak Aktivitesi' : 'Open-Source Activity'}</h2>
            <p className="section-subtitle">
              {isTr
                ? '@unitybtw hesabı altındaki son bir yıllık commit geçmişi.'
                : 'Contribution calendar and commit activity under @unitybtw.'}
            </p>
          </div>
          <a
            href="https://github.com/unitybtw"
            target="_blank"
            rel="noopener noreferrer"
            className="portfolio-text-link gh-profile-link"
          >
            <Github size={16} />
            <span>@unitybtw</span>
            <ExternalLink size={13} />
          </a>
        </div>
      </header>

      <div className="bento-card bento-col-12 gh-heatmap-card">
        <div className="gh-summary">
          <div className="gh-total-count">
            <strong>{totalCount.toLocaleString(isTr ? 'tr-TR' : 'en-US')}</strong>{' '}
            <span>
              {selectedYear === 'last'
                ? (isTr ? 'son bir yıldaki toplam katkı' : 'contributions in the last year')
                : (isTr ? `${selectedYear} yılındaki katkı` : `contributions in ${selectedYear}`)}
            </span>
          </div>

          <div className="gh-year-tabs" role="tablist" aria-label={isTr ? 'Yıl seçimi' : 'Select year'}>
            {YEARS.map((y) => {
              const isSelected = selectedYear === y || (y === YEARS[0] && selectedYear === 'last');
              return (
                <button
                  key={y}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleYearChange(y)}
                  className={`gh-year-btn ${isSelected ? 'is-selected' : ''}`}
                >
                  {y}
                </button>
              );
            })}
          </div>
        </div>

        <div className="gh-mobile-stats" aria-label={isTr ? 'Yıl özeti' : 'Year summary'}>
          <div className="gh-mobile-stat">
            <strong>{totalCount.toLocaleString(isTr ? 'tr-TR' : 'en-US')}</strong>
            <span>{isTr ? 'Toplam katkı' : 'Contributions'}</span>
          </div>
          <div className="gh-mobile-stat">
            <strong>{activeDaysCount}</strong>
            <span>{isTr ? 'Aktif gün' : 'Active days'}</span>
          </div>
          <div className="gh-mobile-stat">
            <strong>{peakCount}</strong>
            <span>{isTr ? 'Günlük zirve' : 'Peak day'}</span>
          </div>
        </div>

        <div className="gh-map-area">
          <div
            ref={containerRef}
            className="gh-heatmap-scroll"
            role="region"
            aria-label={isTr ? 'GitHub katkı takvimi' : 'GitHub contribution calendar'}
            tabIndex={0}
          >
            {weeks.length === 0 ? (
              <div className="gh-grid-placeholder" aria-hidden="true" />
            ) : (
              <div className="gh-grid-inner gh-grid-with-crew" style={{ width: `${gridWidth}px` }}>
                <div className="gh-months-row">
                  {monthLabels.map((m, mIdx) => (
                    <span key={mIdx} style={{ left: `${m.colIndex * 14}px` }}>{m.name}</span>
                  ))}
                </div>

                <div className="gh-matrix-wrap">
                  <div className="gh-days-labels">
                    <span>Mon</span>
                    <span>Wed</span>
                    <span>Fri</span>
                  </div>

                  <div className="gh-weeks-row" onMouseOver={handleGridOver} onMouseOut={handleGridOut} onClick={handleGridTap}>
                    {weeks.map((week, colIdx) => (
                      <div key={colIdx} className="gh-week-col">
                        {week.map((day, rowIdx) => {
                          if (!day) return <span key={rowIdx} className="gh-day gh-day-empty" />;
                          const isTarget = !reducedMotion && targetDateSet.has(day.date);
                          const isDelivered = deliveredDates.has(day.date);
                          const isPending = isTarget && !isDelivered && !crewDone;
                          const stateClass = isPending ? ' gh-day-pending' : isTarget && isDelivered ? ' gh-day-delivered' : '';
                          return (
                            <span
                              key={day.date}
                              className={`gh-day${stateClass}`}
                              data-date={day.date}
                              style={{ backgroundColor: palette[day.level || 0] }}
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                {crewInView && !reducedMotion && deliveryTargets.length > 0 && (
                  <GitHubCommitCrew
                    gridWidth={gridWidth}
                    targets={deliveryTargets}
                    palette={palette}
                    active={crewInView}
                    paused={crewPaused}
                    runId={crewRunId}
                    onDeliver={handleDeliver}
                    onComplete={handleCrewComplete}
                  />
                )}

                {hoveredDay && (
                  <div
                    className="gh-tooltip"
                    style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y}px` }}
                  >
                    <strong>
                      {hoveredDay.count > 0
                        ? (isTr ? `${hoveredDay.count} katkı` : `${hoveredDay.count} contributions`)
                        : (isTr ? 'Katkı yok' : 'No contributions')}
                    </strong>{' '}
                    {isTr ? '· ' : 'on '}
                    {formatTooltipDate(hoveredDay.date)}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="gh-map-footer">
            <div className="gh-footer-left">
              <span className="gh-legend-note gh-legend-desktop">
                {isTr ? 'GitHub API ile senkronize' : 'Synced via GitHub API'}
              </span>
              <span className="gh-legend-note gh-legend-mobile">
                {isTr ? 'Son aylar sağda · detay için dokun' : 'Recent on right · tap any day'}
              </span>
              {!reducedMotion && deliveryTargets.length > 0 && (
                <button
                  type="button"
                  onClick={handleCrewControl}
                  className="gh-crew-control-btn"
                >
                  {crewDone ? (
                    <>
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>{isTr ? 'Ekibi tekrar oynat' : 'Replay crew'}</span>
                    </>
                  ) : crewPaused ? (
                    <>
                      <Play size={12} aria-hidden="true" />
                      <span>{isTr ? 'Devam et' : 'Resume'}</span>
                    </>
                  ) : (
                    <>
                      <Pause size={12} aria-hidden="true" />
                      <span>{isTr ? 'Duraklat' : 'Pause'}</span>
                    </>
                  )}
                </button>
              )}
            </div>
            <div className="gh-legend-scale">
              <span>{isTr ? 'Az' : 'Less'}</span>
              {palette.map((color, cIdx) => (
                <span key={cIdx} className="gh-legend-swatch" style={{ backgroundColor: color }} />
              ))}
              <span>{isTr ? 'Çok' : 'More'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
