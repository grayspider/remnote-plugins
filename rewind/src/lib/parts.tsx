/** Small animated building blocks used by the slides. */
import React, { useEffect, useRef, useState } from 'react';
import { MONTHS, WEEKDAYS, dayKey, fmtHour, type Ranked } from './stats';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

/** Number that counts up from 0 when it mounts. */
export function CountUp({ to, duration = 1800, delay = 0, decimals = 0, suffix = '' }: {
  to: number;
  duration?: number;
  delay?: number;
  decimals?: number;
  suffix?: string;
}) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delay;
    const step = () => {
      const t = Math.max(0, Math.min(1, (performance.now() - start) / duration));
      setV(to * easeOut(t));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, duration, delay]);
  return (
    <>
      {v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </>
  );
}

/** Wrapper that fades/slides its content in after `d` ms. */
export function In({ d = 0, children, className = '', as: Tag = 'div' }: {
  d?: number;
  children: React.ReactNode;
  className?: string;
  as?: any;
}) {
  return (
    <Tag className={`rw-in ${className}`} style={{ animationDelay: `${d}ms` }}>
      {children}
    </Tag>
  );
}

export function MonthBars({ values, peak }: { values: number[]; peak: number }) {
  const max = Math.max(1, ...values);
  return (
    <div className="rw-months">
      {values.map((v, i) => (
        <div key={i} className={`rw-month ${i === peak ? 'rw-month--peak' : ''}`}>
          <div className="rw-month-bar-wrap">
            <div
              className="rw-month-bar"
              style={{ height: `${Math.max(2, (v / max) * 100)}%`, animationDelay: `${600 + i * 70}ms` }}
            >
              {i === peak && <span className="rw-month-val">{v.toLocaleString()}</span>}
            </div>
          </div>
          <span>{MONTHS[i][0]}</span>
        </div>
      ))}
    </div>
  );
}

export function RankList({ items, unit, delay = 500 }: { items: Ranked[]; unit: string; delay?: number }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ol className="rw-rank">
      {items.map((it, i) => (
        <li key={it.id} className="rw-in" style={{ animationDelay: `${delay + i * 220}ms` }}>
          <span className="rw-rank-n">{i + 1}</span>
          <div className="rw-rank-body">
            <div className="rw-rank-name">{it.name || 'Untitled'}</div>
            <div className="rw-rank-bar">
              <div style={{ width: `${(it.count / max) * 100}%`, animationDelay: `${delay + 200 + i * 220}ms` }} />
            </div>
          </div>
          <span className="rw-rank-count">
            {it.count.toLocaleString()} <small>{unit}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** GitHub-style calendar of the year, filling in column by column. */
export function Heatmap({ year, byDay, highlight }: { year: number; byDay: Map<string, number>; highlight?: [string, string] }) {
  const start = new Date(year, 0, 1);
  const offset = (start.getDay() + 6) % 7; // Monday-first rows
  const days = Math.round((new Date(year + 1, 0, 1).getTime() - start.getTime()) / 86_400_000);
  const vals = [...byDay.values()].sort((a, b) => a - b);
  const q = (p: number) => vals[Math.floor((vals.length - 1) * p)] ?? 1;
  const levels = [q(0.25), q(0.5), q(0.8)];
  const cells: JSX.Element[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(year, 0, 1 + i);
    const k = dayKey(d);
    const v = byDay.get(k) ?? 0;
    const lvl = v === 0 ? 0 : v <= levels[0] ? 1 : v <= levels[1] ? 2 : v <= levels[2] ? 3 : 4;
    const col = Math.floor((i + offset) / 7);
    const row = (i + offset) % 7;
    const inStreak = highlight && k >= highlight[0] && k <= highlight[1];
    cells.push(
      <div
        key={k}
        className={`rw-cell rw-l${lvl} ${inStreak ? 'rw-cell--streak' : ''}`}
        style={{ gridColumn: col + 1, gridRow: row + 1, animationDelay: `${400 + col * 28}ms` }}
        title={`${k}: ${v} reviews`}
      />
    );
  }
  return (
    <div className="rw-heat-wrap">
      <div className="rw-heat">{cells}</div>
      <div className="rw-heat-months">
        {MONTHS.map((m) => (
          <span key={m}>{m.slice(0, 3)}</span>
        ))}
      </div>
    </div>
  );
}

/** 24-hour radial bar chart. */
export function StudyClock({ byHour, peak }: { byHour: number[]; peak: number }) {
  const max = Math.max(1, ...byHour);
  const size = 340;
  const c = size / 2;
  const inner = 50;
  const outer = 138;
  return (
    <svg className="rw-clock" viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
      <circle cx={c} cy={c} r={inner - 6} className="rw-clock-face" />
      <circle cx={c} cy={c} r={outer} className="rw-clock-ring" />
      {byHour.map((v, h) => {
        const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
        const len = (v / max) * (outer - inner);
        const w = 0.2;
        const x1 = c + Math.cos(a) * inner;
        const y1 = c + Math.sin(a) * inner;
        const x2 = c + Math.cos(a) * (inner + Math.max(3, len));
        const y2 = c + Math.sin(a) * (inner + Math.max(3, len));
        return (
          <line
            key={h}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            className={`rw-clock-bar ${h === peak ? 'rw-clock-bar--peak' : ''}`}
            strokeWidth={h === peak ? 13 : 10}
            style={{ animationDelay: `${500 + h * 45}ms`, transformOrigin: `${x1}px ${y1}px` }}
            data-w={w}
          />
        );
      })}
      {[0, 6, 12, 18].map((h) => {
        const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
        return (
          <text key={h} x={c + Math.cos(a) * (outer + 16)} y={c + Math.sin(a) * (outer + 16) + 4} className="rw-clock-label">
            {h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`}
          </text>
        );
      })}
      <text x={c} y={c + 5} className="rw-clock-center">{fmtHour(peak)}</text>
    </svg>
  );
}

export function WeekdayBars({ values, peak }: { values: number[]; peak: number }) {
  const max = Math.max(1, ...values);
  return (
    <div className="rw-week">
      {values.map((v, i) => (
        <div key={i} className={`rw-week-row ${i === peak ? 'rw-week-row--peak' : ''}`}>
          <span>{WEEKDAYS[i].slice(0, 3)}</span>
          <div className="rw-week-track">
            <div style={{ width: `${(v / max) * 100}%`, animationDelay: `${900 + i * 90}ms` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AnswerSplit({ a }: { a: { again: number; hard: number; good: number; easy: number } }) {
  const total = Math.max(1, a.again + a.hard + a.good + a.easy);
  const parts = [
    { k: 'Again', v: a.again, c: 'rw-ans-again' },
    { k: 'Hard', v: a.hard, c: 'rw-ans-hard' },
    { k: 'Good', v: a.good, c: 'rw-ans-good' },
    { k: 'Easy', v: a.easy, c: 'rw-ans-easy' },
  ];
  return (
    <div className="rw-answers">
      <div className="rw-ans-bar">
        {parts.map((p, i) => (
          <div key={p.k} className={p.c} style={{ flexGrow: p.v / total, animationDelay: `${700 + i * 150}ms` }} />
        ))}
      </div>
      <div className="rw-ans-legend">
        {parts.map((p, i) => (
          <In key={p.k} d={1100 + i * 120} className="rw-ans-item">
            <i className={p.c} />
            <b>{Math.round((p.v / total) * 100)}%</b>
            <span>{p.k}</span>
          </In>
        ))}
      </div>
    </div>
  );
}

/** Floating confetti-ish particles for celebratory slides. */
export function Sparkles({ count = 26 }: { count?: number }) {
  const items = useRef(
    Array.from({ length: count }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 4,
      dur: 5 + Math.random() * 6,
      size: 4 + Math.random() * 8,
      hue: [45, 320, 190, 140, 270][i % 5],
    }))
  ).current;
  return (
    <div className="rw-sparkles" aria-hidden>
      {items.map((s, i) => (
        <i
          key={i}
          style={{
            left: `${s.left}%`,
            width: s.size,
            height: s.size,
            animationDelay: `${s.delay}s`,
            animationDuration: `${s.dur}s`,
            background: `hsl(${s.hue},95%,70%)`,
          }}
        />
      ))}
    </div>
  );
}
