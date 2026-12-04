import React from 'react';
import {
  AnswerSplit,
  CountUp,
  Heatmap,
  In,
  MonthBars,
  RankList,
  Sparkles,
  StudyClock,
  WeekdayBars,
} from './parts';
import { MONTHS, WEEKDAYS, fmtDate, fmtHour, type YearStats } from './stats';

export interface Slide {
  id: string;
  /** Three colours for the animated background blobs, plus base colour. */
  palette: [string, string, string, string];
  duration: number; // ms before auto-advance; Infinity = wait for the user
  render: () => JSX.Element;
}

export interface SlideContext {
  years: number[];
  onYear: (y: number) => void;
  onStart: () => void;
  onRestart: () => void;
}

const fmt = (n: number) => n.toLocaleString();
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const plural = (n: number, w: string) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const clip = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function buildSlides(s: YearStats, ctx: SlideContext): Slide[] {
  const slides: Slide[] = [];
  const hasReviews = s.reviews > 0;
  const hours = s.minutesStudied / 60;

  // ------------------------------------------------------------ intro
  slides.push({
    id: 'intro',
    palette: ['#7b5cff', '#ff5ca8', '#2ee6d6', '#120c2c'],
    duration: Infinity,
    render: () => (
      <div className="rw-slide rw-center">
        <In d={100} className="rw-kicker">Your year in RemNote</In>
        <In d={300} className="rw-year">{s.year}</In>
        <In d={700} className="rw-lead">
          {s.isCurrentYear ? 'Let’s rewind everything you wrote, reviewed and remembered.' : 'Let’s look back at that year.'}
        </In>
        <In d={1000}>
          <button className="rw-cta" onClick={(e) => { e.stopPropagation(); ctx.onStart(); }}>
            Start ▸
          </button>
        </In>
        {ctx.years.length > 1 && (
          <In d={1200} className="rw-years">
            {ctx.years.map((y) => (
              <button
                key={y}
                className={y === s.year ? 'rw-chip rw-chip--on' : 'rw-chip'}
                onClick={(e) => { e.stopPropagation(); ctx.onYear(y); }}
              >
                {y}
              </button>
            ))}
          </In>
        )}
      </div>
    ),
  });

  if (s.reviews === 0 && s.remsCreated === 0) {
    slides.push({
      id: 'empty',
      palette: ['#4a6cff', '#38d39f', '#9b6bff', '#0d1430'],
      duration: Infinity,
      render: () => (
        <div className="rw-slide rw-center">
          <In className="rw-emoji">🌱</In>
          <In d={200} className="rw-h1">A quiet {s.year}</In>
          <In d={500} className="rw-lead">No new Rems or reviews this year. Pick another year, or come back once you’ve studied a bit!</In>
        </div>
      ),
    });
    return slides;
  }

  // ------------------------------------------------------------ writing
  if (s.remsCreated > 0) {
    slides.push({
      id: 'written',
      palette: ['#ff7a45', '#ffcf3f', '#ff3d77', '#2a0f0a'],
      duration: 8000,
      render: () => (
        <div className="rw-slide">
          <In className="rw-kicker">This year you wrote</In>
          <div className="rw-big"><CountUp to={s.remsCreated} delay={200} /></div>
          <In d={500} className="rw-h2">new Rems</In>
          <In d={900} className="rw-lead">
            That’s about <b>{fmt(Math.round(s.remsCreated / s.daysInPeriod))}</b> every single day.
            {' '}<b>{MONTHS[s.peakMonth]}</b> was your busiest month.
          </In>
          <MonthBars values={s.remsByMonth} peak={s.peakMonth} />
        </div>
      ),
    });

    slides.push({
      id: 'made',
      palette: ['#00c2ff', '#7b5cff', '#00ffa3', '#061428'],
      duration: 8000,
      render: () => (
        <div className="rw-slide rw-center">
          <In className="rw-kicker">You made</In>
          <div className="rw-trio">
            <In d={200} className="rw-trio-item">
              <b><CountUp to={s.remsCreated} delay={300} /></b><span>Rems</span>
            </In>
            <In d={450} className="rw-trio-item">
              <b><CountUp to={s.docsCreated} delay={550} /></b><span>Documents</span>
            </In>
            <In d={700} className="rw-trio-item">
              <b><CountUp to={s.cardsCreated} delay={800} /></b><span>Flashcards</span>
            </In>
          </div>
          {s.wordsWritten > 0 && (
            <In d={1400} className="rw-lead">
              <b>{fmt(s.wordsWritten)}</b> words in total. That’s roughly{' '}
              <b>{plural(Math.max(1, Math.round(s.wordsWritten / 250)), 'page')}</b> of a novel
              {s.wordsWritten > 60000 ? ' — you basically wrote a book' : ''}.
            </In>
          )}
          {s.biggestWriteDay && (
            <In d={1800} className="rw-note">
              Biggest writing day: {fmtDate(s.biggestWriteDay.date)}, with {plural(s.biggestWriteDay.count, 'Rem')}.
            </In>
          )}
        </div>
      ),
    });
  }

  if (s.topWriteDocs.length > 0) {
    slides.push({
      id: 'built',
      palette: ['#ff5ca8', '#ffb347', '#a35cff', '#25081c'],
      duration: 8000,
      render: () => (
        <div className="rw-slide">
          <In className="rw-kicker">Where you built the most</In>
          <In d={200} className="rw-h1">Your top documents</In>
          <RankList items={s.topWriteDocs} unit="new Rems" />
        </div>
      ),
    });
  }

  if (s.firstRem) {
    slides.push({
      id: 'first',
      palette: ['#2ee6d6', '#4a6cff', '#c3f74a', '#05201f'],
      duration: 7000,
      render: () => (
        <div className="rw-slide rw-center">
          <In className="rw-kicker">It all started on {fmtDate(s.firstRem!.date)} with</In>
          <In d={400} className="rw-quote">“{clip(s.firstRem!.name)}”</In>
          <In d={1100} className="rw-note">Your first Rem of {s.year}.</In>
        </div>
      ),
    });
  }

  // ------------------------------------------------------------ reviewing
  if (hasReviews) {
    slides.push({
      id: 'reviews',
      palette: ['#9b6bff', '#ff4fd8', '#4a6cff', '#140a2e'],
      duration: 8000,
      render: () => (
        <div className="rw-slide rw-center">
          <In className="rw-kicker">You reviewed flashcards</In>
          <div className="rw-big"><CountUp to={s.reviews} delay={200} /></div>
          <In d={500} className="rw-h2">times</In>
          <In d={1000} className="rw-lead">
            That’s about{' '}
            <b>{hours >= 1 ? `${fmt(Math.round(hours))} hours` : `${fmt(s.minutesStudied)} minutes`}</b> of focused studying
            {hours >= 4 ? <>, or <b>{plural(Math.round(hours / 2), 'movie')}</b> back to back</> : ''}.
          </In>
          <In d={1400} className="rw-note">
            On average {fmt(Math.round(s.reviews / Math.max(1, s.activeDays)))} cards on the days you studied.
          </In>
        </div>
      ),
    });

    if (s.longestSession) {
      const L = s.longestSession;
      const B = s.biggestSession!;
      slides.push({
        id: 'sessions',
        palette: ['#ff3d5a', '#ff9f1c', '#ff5ca8', '#2a0710'],
        duration: 8500,
        render: () => (
          <div className="rw-slide rw-center">
            <In className="rw-kicker">Your longest study session</In>
            <div className="rw-big"><CountUp to={L.minutes} delay={200} /><span className="rw-unit">min</span></div>
            <In d={700} className="rw-lead">
              on <b>{fmtDate(L.start)}</b>, starting at {time(L.start)}, with {plural(L.reviews, 'card')}.
            </In>
            <div className="rw-pair">
              <In d={1200} className="rw-pair-item">
                <b><CountUp to={B.reviews} delay={1300} /></b>
                <span>cards in your biggest session ({fmtDate(B.start)})</span>
              </In>
              <In d={1450} className="rw-pair-item">
                <b><CountUp to={s.sessions} delay={1550} /></b>
                <span>study sessions in total</span>
              </In>
            </div>
          </div>
        ),
      });
    }

    slides.push({
      id: 'calendar',
      palette: ['#38d39f', '#00c2ff', '#b6ff4a', '#04201a'],
      duration: 9000,
      render: () => (
        <div className="rw-slide">
          <In className="rw-kicker">Showing up</In>
          <In d={150} className="rw-h1">
            You studied on <span className="rw-accent"><CountUp to={s.activeDays} delay={300} /></span> days
          </In>
          <Heatmap
            year={s.year}
            byDay={s.reviewsByDay}
            highlight={s.longestStreak.length > 1 ? [s.longestStreak.start, s.longestStreak.end] : undefined}
          />
          <div className="rw-pair">
            <In d={1900} className="rw-pair-item">
              <b>🔥 {plural(s.longestStreak.length, 'day')}</b>
              <span>
                longest streak
                {s.longestStreak.length > 1 ? ` (${fmtDate(s.longestStreak.start)} – ${fmtDate(s.longestStreak.end)})` : ''}
              </span>
            </In>
            {s.bestDay && (
              <In d={2100} className="rw-pair-item">
                <b>{plural(s.bestDay.count, 'review')}</b>
                <span>on your biggest day, {fmtDate(s.bestDay.date)}</span>
              </In>
            )}
            {s.isCurrentYear && (
              <In d={2300} className="rw-pair-item">
                <b>{plural(s.currentStreak, 'day')}</b>
                <span>current streak{s.currentStreak > 0 ? ' — keep it going!' : ''}</span>
              </In>
            )}
          </div>
        </div>
      ),
    });

    slides.push({
      id: 'clock',
      palette: ['#4a6cff', '#9b6bff', '#00e0ff', '#070d2a'],
      duration: 9000,
      render: () => (
        <div className="rw-slide rw-split">
          <div>
            <In className="rw-kicker">Your study clock</In>
            <In d={200} className="rw-h1">
              Prime time: <span className="rw-accent">{fmtHour(s.peakHour)}</span>
            </In>
            <In d={500} className="rw-lead">
              {s.peakHour >= 21 || s.peakHour < 4
                ? 'A true night owl. Your brain clocks in when everyone else clocks out.'
                : s.peakHour < 10
                ? 'An early riser. You get your learning done before the day starts.'
                : s.peakHour < 17
                ? 'A daytime learner, fitting reviews into the middle of the day.'
                : 'An evening studier, winding down with your flashcards.'}
            </In>
            <In d={700} className="rw-note">Your favourite day: <b>{WEEKDAYS[s.peakWeekday]}</b></In>
            <WeekdayBars values={s.byWeekday} peak={s.peakWeekday} />
            {s.latestNight && (
              <In d={1700} className="rw-note">
                🌙 Latest-night review: <b>{time(s.latestNight.date)}</b> on {fmtDate(s.latestNight.date)}. Go to bed!
              </In>
            )}
          </div>
          <In d={300} className="rw-clock-wrap">
            <StudyClock byHour={s.byHour} peak={s.peakHour} />
          </In>
        </div>
      ),
    });

    slides.push({
      id: 'answers',
      palette: ['#00ffa3', '#ffd23f', '#ff5c5c', '#08201a'],
      duration: 8000,
      render: () => (
        <div className="rw-slide rw-center">
          <In className="rw-kicker">When asked, you remembered</In>
          <div className="rw-big"><CountUp to={s.accuracy * 100} delay={200} suffix="%" /></div>
          <In d={500} className="rw-h2">of the time</In>
          <AnswerSplit a={s.answers} />
        </div>
      ),
    });

    if (s.topStudyDocs.length > 0) {
      slides.push({
        id: 'topics',
        palette: ['#ffcf3f', '#ff7a45', '#ff3d77', '#291a05'],
        duration: 8500,
        render: () => (
          <div className="rw-slide">
            <In className="rw-kicker">What you studied most</In>
            <In d={200} className="rw-h1">Your top topics</In>
            <RankList items={s.topStudyDocs} unit="reviews" />
          </div>
        ),
      });
    }

    if (s.nemesis || s.comeback || s.mostReviewed) {
      slides.push({
        id: 'cards',
        palette: ['#ff3d5a', '#7b5cff', '#ff9f1c', '#1d0718'],
        duration: 10000,
        render: () => (
          <div className="rw-slide">
            <In className="rw-kicker">Cards with a story</In>
            <div className="rw-cards">
              {s.nemesis && (
                <In d={200} className="rw-flash rw-flash--nemesis">
                  <div className="rw-flash-tag">😈 Your nemesis</div>
                  <div className="rw-flash-text">{clip(s.nemesis.name, 110)}</div>
                  <div className="rw-flash-meta">Forgot it {plural(s.nemesis.count, 'time')} out of {s.nemesis.total}</div>
                </In>
              )}
              {s.comeback && (
                <In d={600} className="rw-flash rw-flash--comeback">
                  <div className="rw-flash-tag">💪 Comeback of the year</div>
                  <div className="rw-flash-text">{clip(s.comeback.name, 110)}</div>
                  <div className="rw-flash-meta">Forgot it {plural(s.comeback.count, 'time')}, then nailed it 3 in a row</div>
                </In>
              )}
              {s.mostReviewed && (
                <In d={1000} className="rw-flash rw-flash--most">
                  <div className="rw-flash-tag">🔁 Most reviewed</div>
                  <div className="rw-flash-text">{clip(s.mostReviewed.name, 110)}</div>
                  <div className="rw-flash-meta">Seen {plural(s.mostReviewed.count, 'time')} this year</div>
                </In>
              )}
            </div>
          </div>
        ),
      });
    }
  }

  // ------------------------------------------------------------ persona
  slides.push({
    id: 'persona',
    palette: ['#ff4fd8', '#ffcf3f', '#00e0ff', '#1a0a26'],
    duration: 10000,
    render: () => (
      <div className="rw-slide rw-center">
        <Sparkles />
        <In className="rw-kicker">Your {s.year} study personality is…</In>
        <div className="rw-persona-emoji">{s.persona.emoji}</div>
        <div className="rw-persona-title">
          {s.persona.title.split('').map((ch, i) => (
            <span key={i} style={{ animationDelay: `${1300 + i * 45}ms` }}>{ch === ' ' ? ' ' : ch}</span>
          ))}
        </div>
        <In d={2200} className="rw-lead">{s.persona.blurb}</In>
        {s.persona.traits.length > 0 && (
          <div className="rw-traits">
            {s.persona.traits.map((t, i) => (
              <In key={t} d={2600 + i * 150} as="span" className="rw-chip rw-chip--on">{t}</In>
            ))}
          </div>
        )}
      </div>
    ),
  });

  // ------------------------------------------------------------ summary
  slides.push({
    id: 'summary',
    palette: ['#7b5cff', '#ff5ca8', '#2ee6d6', '#120c2c'],
    duration: Infinity,
    render: () => (
      <div className="rw-slide rw-center">
        <In className="rw-summary">
          <div className="rw-summary-head">
            <span>RemNote Rewind</span>
            <b>{s.year}</b>
          </div>
          <div className="rw-summary-persona">
            <span>{s.persona.emoji}</span> {s.persona.title}
          </div>
          <div className="rw-summary-grid">
            <div><b>{fmt(s.remsCreated)}</b><span>Rems written</span></div>
            <div><b>{fmt(s.cardsCreated)}</b><span>Flashcards made</span></div>
            <div><b>{fmt(s.reviews)}</b><span>Reviews</span></div>
            <div><b>{hours >= 1 ? `${fmt(Math.round(hours))}h` : `${s.minutesStudied}m`}</b><span>Studied</span></div>
            <div><b>{fmt(s.activeDays)}</b><span>Days active</span></div>
            <div><b>{s.longestStreak.length}</b><span>Best streak</span></div>
            <div><b>{hasReviews ? `${Math.round(s.accuracy * 100)}%` : '–'}</b><span>Remembered</span></div>
            <div><b>{hasReviews ? fmtHour(s.peakHour) : '–'}</b><span>Prime time</span></div>
          </div>
          {s.topStudyDocs[0] && (
            <div className="rw-summary-foot">
              Top topic: <b>{s.topStudyDocs[0].name}</b>
            </div>
          )}
        </In>
        <In d={600}>
          <button className="rw-cta rw-cta--ghost" onClick={(e) => { e.stopPropagation(); ctx.onRestart(); }}>
            ↺ Watch again
          </button>
        </In>
      </div>
    ),
  });

  return slides;
}
