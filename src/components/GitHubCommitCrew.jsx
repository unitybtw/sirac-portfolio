import { useEffect, useRef } from 'react';
import { createAtlasLoader } from '../utils/atlasLoader';
import contacts from '../data/miniCrewContacts.json';

const ATLAS = {
  carry: { file: 'carry.webp', width: 112, height: 240, cols: 12, cycle: [59, 96], stride: 0.24, facesRight: true },
  carryRelease: { file: 'carry-release.webp', width: 112, height: 240, cols: 12, cycle: [89, 122], walkStart: 68, stride: 0.26, facesRight: false },
};

const SQUARE_SIZE = 11;
const ROW_STEP = 14;
const MATRIX_LEFT = 30; // 24px day labels + 6px gap
const MATRIX_TOP = 18;  // 18px months row
const MATRIX_HEIGHT = 7 * ROW_STEP - 3; // 95px
const RUNWAY_HEIGHT = 68;
const CHAR_HEIGHT = 64;
const FRAME = 1000 / 30; // the footage is 24 fps; drawing it at 60 or 120 only costs battery

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export default function GitHubCommitCrew({
  gridWidth,
  targets,
  palette,
  active,
  paused,
  runId,
  onDeliver,
  onComplete,
}) {
  const canvasRef = useRef(null);
  const onDeliverRef = useRef(onDeliver);
  const onCompleteRef = useRef(onComplete);
  const pausedRef = useRef(paused);
  const wakeRef = useRef(() => {});

  useEffect(() => { onDeliverRef.current = onDeliver; }, [onDeliver]);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);
  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) wakeRef.current();
  }, [paused]);

  const totalHeight = MATRIX_TOP + MATRIX_HEIGHT + RUNWAY_HEIGHT;
  const groundY = totalHeight - 5;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active || !targets.length || gridWidth <= 0) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      targets.forEach((t) => onDeliverRef.current?.(t.date));
      onCompleteRef.current?.();
      return undefined;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let disposed = false;
    let raf = 0;
    let lastTime = 0;
    let elapsed = 0;
    let onScreen = false;
    const images = {};
    const deliveredSet = new Set();
    const flyingBlocks = [];
    const pulses = [];

    // Partition targets into 3 spatial zones (left, middle, right) so workers never bunch up
    const workerCount = Math.min(3, targets.length);
    const queues = Array.from({ length: workerCount }, () => []);
    targets.forEach((target, idx) => {
      const zone = Math.min(workerCount - 1, Math.floor((idx * workerCount) / targets.length));
      queues[zone].push(target);
    });

    const workers = queues.map((queue, idx) => {
      const fromLeft = idx % 2 === 0;
      const first = queue[0];
      const spawnX = fromLeft ? Math.max(-44, first.x - 140) : Math.min(gridWidth + 44, first.x + 140);
      return {
        id: idx,
        queue,
        taskIndex: 0,
        phase: 'wait', // wait -> carry -> release -> done
        waitUntil: idx * 0.65,
        x: spawnX,
        startX: spawnX,
        targetX: first.x + SQUARE_SIZE / 2,
        facingRight: first.x + SQUARE_SIZE / 2 >= spawnX,
        walkDist: 0,
        releaseTime: 0,
        speed: 62 + (idx % 2) * 8,
        color: palette[first.level || 3] || '#39d353',
        date: first.date,
        targetY: first.y,
      };
    });

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(gridWidth * dpr);
    canvas.height = Math.ceil(totalHeight * dpr);

    const drawRoundedRect = (x, y, size, radius, fill) => {
      ctx.save();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, size, size, radius);
      ctx.fill();
      // Subtle top highlight so the carried commit block reads crisply on dark background
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.roundRect(x + 1, y + 1, size - 2, Math.max(2, size * 0.26), 1.5);
      ctx.fill();
      ctx.restore();
    };

    const drawSprite = (poseName, frameIdx, cx, facingRight) => {
      const img = images[poseName];
      if (!img) return null;
      const cfg = ATLAS[poseName];
      const cell = contacts[poseName]?.[frameIdx] || contacts[poseName]?.[cfg.cycle[0]];
      const [handX, handY, shoeX, floorY, bodyX] = cell;
      const cw = img.naturalWidth ? img.naturalWidth / cfg.cols : cfg.width;
      const ch = img.naturalHeight ? img.naturalHeight / cfg.cols : cfg.height;
      const drawW = (cw / ch) * CHAR_HEIGHT;
      const flip = facingRight !== cfg.facesRight;

      // Ground shadow anchored under the worker's shoes
      const shadowOffsetX = (flip ? bodyX - shoeX : shoeX - bodyX) * drawW;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(cx + shadowOffsetX, groundY + 1, CHAR_HEIGHT * 0.14, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(cx, groundY - floorY * CHAR_HEIGHT);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(
        img,
        (frameIdx % cfg.cols) * cw,
        Math.floor(frameIdx / cfg.cols) * ch,
        cw,
        ch,
        -bodyX * drawW,
        0,
        drawW,
        CHAR_HEIGHT
      );
      ctx.restore();

      const worldHandX = cx + (flip ? (bodyX - handX) : (handX - bodyX)) * drawW;
      const worldHandY = groundY - floorY * CHAR_HEIGHT + handY * CHAR_HEIGHT;
      return { handX: worldHandX, handY: worldHandY };
    };

    const startNextTask = (w) => {
      w.taskIndex += 1;
      if (w.taskIndex >= w.queue.length) {
        w.phase = 'done';
        return;
      }
      const next = w.queue[w.taskIndex];
      const fromLeft = next.x < gridWidth * 0.5;
      w.x = fromLeft ? Math.max(-44, next.x - 130) : Math.min(gridWidth + 44, next.x + 130);
      w.targetX = next.x + SQUARE_SIZE / 2;
      w.facingRight = w.targetX >= w.x;
      w.walkDist = 0;
      w.releaseTime = 0;
      w.color = palette[next.level || 3] || '#39d353';
      w.date = next.date;
      w.targetY = next.y;
      w.phase = 'carry';
    };

    const tick = (now) => {
      raf = 0;
      if (disposed) return;
      if (document.hidden || !onScreen || pausedRef.current) {
        lastTime = 0;
        return;
      }
      if (!images.carry || !images.carryRelease) return;

      if (lastTime && now - lastTime < FRAME - 4) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
      lastTime = now;
      elapsed += dt;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, gridWidth, totalHeight);

      // Subtle editorial runway line under the commit matrix
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 245, 238, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MATRIX_LEFT, groundY + 1.5);
      ctx.lineTo(gridWidth - 8, groundY + 1.5);
      ctx.stroke();
      ctx.restore();

      let anyActive = false;

      // Update & draw workers
      for (const w of workers) {
        if (w.phase === 'done') continue;
        anyActive = true;

        if (w.phase === 'wait') {
          if (elapsed >= w.waitUntil) w.phase = 'carry';
          continue;
        }

        if (w.phase === 'carry') {
          const dir = w.facingRight ? 1 : -1;
          const step = w.speed * dt;
          const remaining = Math.abs(w.targetX - w.x);
          if (remaining <= step) {
            w.x = w.targetX;
            // Launch green commit square from hands up to exact calendar cell
            const carryCfg = ATLAS.carry;
            const cycleLen = carryCfg.cycle[1] - carryCfg.cycle[0];
            const stridePx = CHAR_HEIGHT * carryCfg.stride;
            const frame = carryCfg.cycle[0] + Math.floor((w.walkDist / stridePx) * cycleLen) % cycleLen;
            const handPos = drawSprite('carry', frame, w.x, w.facingRight);
            flyingBlocks.push({
              date: w.date,
              color: w.color,
              startX: (handPos?.handX ?? w.x) - SQUARE_SIZE / 2,
              startY: (handPos?.handY ?? (groundY - CHAR_HEIGHT * 0.9)) - SQUARE_SIZE,
              endX: w.targetX - SQUARE_SIZE / 2,
              endY: w.targetY,
              t: 0,
              duration: 0.48,
            });
            w.phase = 'release';
            w.releaseTime = 0;
          } else {
            w.x += dir * step;
            w.walkDist += step;
            const carryCfg = ATLAS.carry;
            const cycleLen = carryCfg.cycle[1] - carryCfg.cycle[0];
            const stridePx = CHAR_HEIGHT * carryCfg.stride;
            const frame = carryCfg.cycle[0] + Math.floor((w.walkDist / stridePx) * cycleLen) % cycleLen;
            const handPos = drawSprite('carry', frame, w.x, w.facingRight);
            if (handPos) {
              drawRoundedRect(
                handPos.handX - SQUARE_SIZE / 2,
                handPos.handY - SQUARE_SIZE - 1,
                SQUARE_SIZE,
                2.5,
                w.color
              );
            }
          }
          continue;
        }

        if (w.phase === 'release') {
          const relCfg = ATLAS.carryRelease;
          w.releaseTime += dt;
          const walkDelay = relCfg.walkStart / 24;
          const period = relCfg.cycle[1] - relCfg.cycle[0];
          const frame = w.releaseTime < walkDelay
            ? Math.min(relCfg.walkStart, Math.floor(w.releaseTime * 24))
            : relCfg.cycle[0] + Math.floor((w.releaseTime - walkDelay) * 24) % period;

          const exitDir = w.facingRight ? -1 : 1; // Turn back smoothly after dropping off
          if (w.releaseTime > walkDelay) {
            w.x += exitDir * (w.speed * 1.15) * dt;
          }
          drawSprite('carryRelease', frame, w.x, exitDir > 0);

          const offStage = w.releaseTime > walkDelay + 1.05 || w.x < -48 || w.x > gridWidth + 48;
          if (offStage) {
            startNextTask(w);
          }
        }
      }

      // Update & draw flying commit squares lifting into the calendar
      for (let i = flyingBlocks.length - 1; i >= 0; i -= 1) {
        const b = flyingBlocks[i];
        anyActive = true;
        b.t += dt / b.duration;
        if (b.t >= 1) {
          flyingBlocks.splice(i, 1);
          if (!deliveredSet.has(b.date)) {
            deliveredSet.add(b.date);
            onDeliverRef.current?.(b.date);
            pulses.push({ x: b.endX + SQUARE_SIZE / 2, y: b.endY + SQUARE_SIZE / 2, color: b.color, t: 0 });
          }
          continue;
        }
        const p = easeOutCubic(b.t);
        const arc = Math.sin(b.t * Math.PI) * 10;
        const bx = b.startX + (b.endX - b.startX) * p;
        const by = b.startY + (b.endY - b.startY) * p - arc;
        const scale = b.t > 0.7 ? 1 + (easeOutBack((b.t - 0.7) / 0.3) - 1) * 0.2 : 1.06;
        const size = SQUARE_SIZE * scale;
        drawRoundedRect(bx - (size - SQUARE_SIZE) / 2, by - (size - SQUARE_SIZE) / 2, size, 2.5, b.color);
      }

      // Draw crisp arrival pulse rings when squares lock into place
      for (let i = pulses.length - 1; i >= 0; i -= 1) {
        const pulse = pulses[i];
        anyActive = true;
        pulse.t += dt / 0.45;
        if (pulse.t >= 1) {
          pulses.splice(i, 1);
          continue;
        }
        const alpha = (1 - pulse.t) * 0.65;
        const radius = 5 + easeOutCubic(pulse.t) * 11;
        ctx.save();
        ctx.strokeStyle = pulse.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pulse.x, pulse.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (anyActive) {
        raf = requestAnimationFrame(tick);
      } else {
        onCompleteRef.current?.();
      }
    };

    const wake = () => {
      if (!raf && !disposed && !document.hidden && onScreen && !pausedRef.current && images.carry && images.carryRelease) {
        raf = requestAnimationFrame(tick);
      }
    };
    wakeRef.current = wake;

    const loader = createAtlasLoader({
      files: { carry: ATLAS.carry.file, carryRelease: ATLAS.carryRelease.file },
      baseURL: import.meta.env.BASE_URL,
      small: window.matchMedia('(max-width: 768px)').matches,
      onLoad: (name, img) => {
        images[name] = img;
        wake();
      },
      onError: () => {
        // Graceful fallback: reveal all cells immediately if sprites fail to load
        targets.forEach((t) => onDeliverRef.current?.(t.date));
        onCompleteRef.current?.();
      },
    });

    loader.load('carry');
    loader.load('carryRelease');

    const onVisibility = () => {
      if (!document.hidden) wake();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const seen = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      wake();
    });
    seen.observe(canvas);

    return () => {
      disposed = true;
      wakeRef.current = () => {};
      cancelAnimationFrame(raf);
      loader.dispose();
      seen.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, gridWidth, targets, palette, runId, totalHeight, groundY]);

  return (
    <canvas
      ref={canvasRef}
      className="gh-crew-canvas"
      aria-hidden="true"
      style={{ width: `${gridWidth}px`, height: `${totalHeight}px` }}
    />
  );
}
