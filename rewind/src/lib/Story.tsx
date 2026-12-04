import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Slide } from './Slides';

export function Story({ slides, index, setIndex }: { slides: Slide[]; index: number; setIndex: (i: number) => void }) {
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const slide = slides[Math.min(index, slides.length - 1)];

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(slides.length - 1, i));
      elapsed.current = 0;
      setProgress(0);
      setIndex(next);
    },
    [slides.length, setIndex]
  );

  // Timer for auto-advance; pauses with Space, while hidden, or on the last slide.
  useEffect(() => {
    let raf = 0;
    let cancelled = false; // a state update inside step can run this effect's cleanup mid-frame
    let last = performance.now();
    const step = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(100, now - last);
      last = now;
      if (!paused && isFinite(slide.duration) && !document.hidden) {
        elapsed.current += dt;
        const p = Math.min(1, elapsed.current / slide.duration);
        setProgress(p);
        if (p >= 1) {
          cancelled = true;
          go(index + 1);
          return;
        }
      }
      if (!cancelled) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [index, paused, slide, go]);

  useEffect(() => {
    rootRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      } else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, go]);

  const [c1, c2, c3, base] = slide.palette;

  return (
    <div
      className="rw-root"
      ref={rootRef}
      tabIndex={0}
      style={{ background: base }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX - r.left < r.width * 0.3) go(index - 1);
        else go(index + 1);
      }}
    >
      {/* Animated gradient blobs; colours cross-fade between slides. */}
      <div className="rw-bg" aria-hidden>
        <i style={{ background: c1 }} />
        <i style={{ background: c2 }} />
        <i style={{ background: c3 }} />
        <div className="rw-grain" />
      </div>

      <div className="rw-bars">
        {slides.map((s, i) => (
          <div key={s.id} className="rw-bar">
            <div style={{ width: `${i < index ? 100 : i === index ? (isFinite(slide.duration) ? progress * 100 : 100) : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="rw-controls">
        <button
          title={paused ? 'Play (Space)' : 'Pause (Space)'}
          onClick={(e) => {
            e.stopPropagation();
            setPaused(!paused);
          }}
        >
          {paused ? '▶' : '❚❚'}
        </button>
      </div>

      <div className="rw-stage" key={slide.id}>
        {slide.render()}
      </div>

      {index > 0 && index < slides.length - 1 && <div className="rw-hint">Click or → for next · ← back · Space to pause</div>}
    </div>
  );
}
