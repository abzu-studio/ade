// A living backdrop: a slow interference of waves, quantised through a 4×4 Bayer dither into the
// same dots the screen uses. It sits behind the modules, so it only shows in the gaps between them.
// The pointer plays it: moving drops rings whose strength follows speed, a lens brightens the field
// under the cursor, a wake trails behind the direction of travel, and a press sends a large ring.
import { useEffect, useRef } from 'react';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const CELL = 11; // CSS pixels between dots
const FPS = 30;
const MAX_RINGS = 28;

interface Ring { x: number; y: number; born: number; amp: number; speed: number }

export function Backdrop({ edition }: { edition: 'blanca' | 'negra' }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The field is the abzu, the deep fresh water under everything: lapis blue. Its crests carry the gold of the adê.
    const ink = edition === 'negra' ? '92,140,255' : '33,82,200';
    const inkAlpha = edition === 'negra' ? 0.5 : 0.38;
    const sig = '242,169,0';
    let w = 0, h = 0, cols = 0, rows = 0, dpr = 1;
    let raf = 0, last = 0, t = Math.random() * 100;

    // Pointer state, in cells. `vel` is smoothed velocity in cells per second.
    const ptr = { x: -999, y: -999, px: -999, py: -999, vx: 0, vy: 0, seen: false, lastMove: 0 };
    const focus = { x: 0.7, y: 0.3 };
    const rings: Ring[] = [];
    let travelled = 0;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      cols = Math.ceil(w / CELL) + 1; rows = Math.ceil(h / CELL) + 1;
    };

    const drop = (x: number, y: number, amp: number, speed: number) => {
      rings.push({ x, y, born: t, amp, speed });
      if (rings.length > MAX_RINGS) rings.shift();
    };

    const move = (e: PointerEvent) => {
      const x = e.clientX / CELL, y = e.clientY / CELL, now = performance.now();
      if (ptr.seen) {
        const dt = Math.max(8, now - ptr.lastMove) / 1000;
        const dx = x - ptr.x, dy = y - ptr.y;
        ptr.vx = ptr.vx * 0.7 + (dx / dt) * 0.3;
        ptr.vy = ptr.vy * 0.7 + (dy / dt) * 0.3;
        travelled += Math.hypot(dx, dy);
        // A ring every few cells of travel; faster strokes make stronger, faster rings.
        if (travelled > 3.5) {
          travelled = 0;
          const speed = Math.min(Math.hypot(ptr.vx, ptr.vy), 160);
          drop(x, y, 0.25 + Math.min(speed / 160, 1) * 0.55, 10 + speed * 0.12);
        }
      }
      ptr.px = ptr.x; ptr.py = ptr.y;
      ptr.x = x; ptr.y = y; ptr.seen = true; ptr.lastMove = now;
    };
    const press = (e: PointerEvent) => drop(e.clientX / CELL, e.clientY / CELL, 1.1, 28);
    const leave = () => { ptr.seen = false; ptr.x = ptr.y = -999; };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (ptr.seen) {
        focus.x += (ptr.x / cols - focus.x) * 0.06;
        focus.y += (ptr.y / rows - focus.y) * 0.06;
      }
      // Velocity eases back to rest when the pointer stops.
      if (performance.now() - ptr.lastMove > 60) { ptr.vx *= 0.88; ptr.vy *= 0.88; }
      const fx = focus.x * cols, fy = focus.y * rows;
      const speed = Math.hypot(ptr.vx, ptr.vy);
      const ux = speed > 0.01 ? ptr.vx / speed : 0, uy = speed > 0.01 ? ptr.vy / speed : 0;
      const wake = Math.min(speed / 90, 1);

      // Retire rings that have faded.
      while (rings.length && t - rings[0].born > 3.2) rings.shift();

      const base = new Path2D(), crest = new Path2D();
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const dx = x - fx, dy = (y - fy) * 1.3;
          const d = Math.sqrt(dx * dx + dy * dy);
          let v = Math.sin(x * 0.07 + t * 0.5) + Math.sin(y * 0.11 - t * 0.35)
            + Math.sin((x + y) * 0.045 + t * 0.25) + 1.4 * Math.sin(d * 0.16 - t * 1.1);
          v = (v + 4.4) / 8.8;
          v = v * v * (3 - 2 * v);
          v *= 0.62;

          let lit = 0;
          if (ptr.seen) {
            const px = x - ptr.x, py = y - ptr.y;
            const pd2 = px * px + py * py;
            // Lens: the field brightens under the pointer.
            lit += 0.42 * Math.exp(-pd2 / 60);
            // Wake: a fan of energy behind the direction of travel.
            if (wake > 0.02) {
              const along = -(px * ux + py * uy);
              const across = Math.abs(px * uy - py * ux);
              if (along > 0 && along < 40) lit += wake * 0.5 * Math.exp(-along / 14) * Math.exp(-(across * across) / (8 + along * 1.4));
            }
          }
          // Rings travelling out from where the pointer moved or pressed.
          for (const r of rings) {
            const age = t - r.born;
            const rx = x - r.x, ry = y - r.y;
            const rd = Math.sqrt(rx * rx + ry * ry);
            const band = rd - age * r.speed;
            if (band > -3 && band < 3) lit += r.amp * Math.exp(-age * 1.3) * (1 - Math.abs(band) / 3);
          }
          v += lit;
          if (v > BAYER[(y & 3) * 4 + (x & 3)]) {
            const cx = x * CELL, cy = y * CELL;
            const hot = lit > 0.32 || (v > 0.5 && d < 30);
            const path = hot ? crest : base;
            const rad = hot ? 1.6 : 1.4;
            path.moveTo(cx + rad, cy);
            path.arc(cx, cy, rad, 0, Math.PI * 2);
          }
        }
      }
      ctx.fillStyle = `rgba(${ink},${inkAlpha})`;
      ctx.fill(base);
      ctx.fillStyle = `rgba(${sig},${edition === 'negra' ? 0.75 : 0.6})`;
      ctx.fill(crest);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < 1000 / FPS) return;
      t += last ? Math.min(now - last, 100) / 1000 : 0.016;
      last = now;
      draw();
    };

    resize();
    window.addEventListener('resize', resize);
    if (!still) {
      window.addEventListener('pointermove', move, { passive: true });
      window.addEventListener('pointerdown', press, { passive: true });
      document.addEventListener('pointerleave', leave);
      raf = requestAnimationFrame(loop);
    } else draw();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', press);
      document.removeEventListener('pointerleave', leave);
    };
  }, [edition]);

  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}
