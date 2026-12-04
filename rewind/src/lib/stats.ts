/**
 * Pure year-in-review statistics. No SDK calls: the widget gathers plain data
 * and this turns it into everything the slides show.
 */

export interface InRem {
  id: string;
  parent: string | null;
  createdAt: number;
  name: string;
}

export interface InReview {
  date: number;
  score: number;
  responseTime?: number;
  isCram?: boolean;
}

export interface InCard {
  id: string;
  remId: string;
  createdAt: number;
  history: InReview[];
}

export interface Ranked {
  id: string;
  name: string;
  count: number;
}

export interface Persona {
  title: string;
  emoji: string;
  blurb: string;
  traits: string[];
}

export interface YearStats {
  year: number;
  isCurrentYear: boolean;
  daysInPeriod: number;

  remsCreated: number;
  remsByMonth: number[];
  peakMonth: number;
  topWriteDocs: Ranked[];
  firstRem: { name: string; date: number } | null;
  biggestWriteDay: { date: string; count: number } | null;

  docsCreated: number;
  wordsWritten: number;

  cardsCreated: number;
  reviews: number;
  sessions: number;
  longestSession: { start: number; minutes: number; reviews: number } | null;
  biggestSession: { start: number; minutes: number; reviews: number } | null;
  latestNight: { date: number } | null;
  comeback: (Ranked & { total: number }) | null;
  minutesStudied: number;
  reviewsByDay: Map<string, number>; // 'YYYY-MM-DD' -> count
  activeDays: number;
  longestStreak: { length: number; start: string; end: string };
  currentStreak: number;
  bestDay: { date: string; count: number } | null;
  byHour: number[];
  byWeekday: number[]; // 0 = Monday
  peakHour: number;
  peakWeekday: number;
  answers: { again: number; hard: number; good: number; easy: number };
  accuracy: number; // 0..1, share of reviews not answered "Again"
  nemesis: (Ranked & { total: number }) | null;
  mostReviewed: Ranked | null;
  topStudyDocs: Ranked[];
  persona: Persona;
}

// Review scores that are real answers (not manual reschedules etc.).
const AGAIN = 0;
const HARD = 0.5;
const GOOD = 1;
const EASY = 1.5;
const MAX_REVIEW_MS = 60_000; // cap so walking away mid-review doesn't count
const DEFAULT_REVIEW_MS = 8_000; // when no response time was recorded

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const dayKey = (t: number | Date) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const keyToDate = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Years that have any activity, newest first. */
export function activeYears(rems: InRem[], cards: InCard[]): number[] {
  const ys = new Set<number>();
  for (const r of rems) if (r.createdAt) ys.add(new Date(r.createdAt).getFullYear());
  for (const c of cards) for (const h of c.history) ys.add(new Date(h.date).getFullYear());
  return [...ys].filter((y) => y > 2000).sort((a, b) => b - a);
}

/**
 * @param docOf maps a Rem id to the document it lives in (or null), so
 *              Rems and reviews can be credited to documents.
 */
export function computeStats(
  rems: InRem[],
  cards: InCard[],
  year: number,
  docOf: (remId: string) => { id: string; name: string } | null,
  isDoc: (remId: string) => boolean = () => false,
  now = Date.now()
): YearStats {
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  const inYear = (t: number) => t >= start && t < end;
  const isCurrentYear = new Date(now).getFullYear() === year;
  const periodEnd = isCurrentYear ? now : end;
  const daysInPeriod = Math.max(1, Math.ceil((periodEnd - start) / 86_400_000));
  const remById = new Map(rems.map((r) => [r.id, r]));

  // ---------------------------------------------------------------- writing
  const remsByMonth = new Array(12).fill(0);
  const writeDocs = new Map<string, Ranked>();
  const writeDays = new Map<string, number>();
  let remsCreated = 0;
  let docsCreated = 0;
  let wordsWritten = 0;
  let firstRem: YearStats['firstRem'] = null;
  for (const r of rems) {
    if (!inYear(r.createdAt)) continue;
    remsCreated++;
    if (isDoc(r.id)) docsCreated++;
    wordsWritten += r.name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    remsByMonth[new Date(r.createdAt).getMonth()]++;
    const k = dayKey(r.createdAt);
    writeDays.set(k, (writeDays.get(k) ?? 0) + 1);
    if (r.name.trim().length > 2 && (!firstRem || r.createdAt < firstRem.date)) {
      firstRem = { name: r.name, date: r.createdAt };
    }
    const doc = docOf(r.id);
    if (doc && doc.id !== r.id) {
      const e = writeDocs.get(doc.id) ?? { id: doc.id, name: doc.name, count: 0 };
      e.count++;
      writeDocs.set(doc.id, e);
    }
  }
  const biggestWriteDay = maxEntry(writeDays);

  // -------------------------------------------------------------- reviewing
  const reviewsByDay = new Map<string, number>();
  const byHour = new Array(24).fill(0);
  const byWeekday = new Array(7).fill(0);
  const answers = { again: 0, hard: 0, good: 0, easy: 0 };
  const studyDocs = new Map<string, Ranked>();
  let reviews = 0;
  let ms = 0;
  let cardsCreated = 0;
  let nemesis: YearStats['nemesis'] = null;
  let mostReviewed: Ranked | null = null;
  let cram = 0;
  let comeback: YearStats['comeback'] = null;
  const times: { t: number; ms: number }[] = [];

  for (const c of cards) {
    if (inYear(c.createdAt)) cardsCreated++;
    let n = 0;
    let again = 0;
    for (const h of c.history) {
      if (!inYear(h.date)) continue;
      if (h.score !== AGAIN && h.score !== HARD && h.score !== GOOD && h.score !== EASY) continue;
      n++;
      reviews++;
      if (h.isCram) cram++;
      if (h.score === AGAIN) {
        answers.again++;
        again++;
      } else if (h.score === HARD) answers.hard++;
      else if (h.score === GOOD) answers.good++;
      else answers.easy++;
      const rms = Math.min(MAX_REVIEW_MS, h.responseTime && h.responseTime > 0 ? h.responseTime : DEFAULT_REVIEW_MS);
      ms += rms;
      times.push({ t: h.date, ms: rms });
      const d = new Date(h.date);
      const k = dayKey(d);
      reviewsByDay.set(k, (reviewsByDay.get(k) ?? 0) + 1);
      byHour[d.getHours()]++;
      byWeekday[(d.getDay() + 6) % 7]++;
    }
    if (!n) continue;
    const name = remById.get(c.remId)?.name || 'Untitled card';
    if (!mostReviewed || n > mostReviewed.count) mostReviewed = { id: c.remId, name, count: n };
    if (again > 0 && (!nemesis || again > nemesis.count || (again === nemesis.count && n > nemesis.total))) {
      nemesis = { id: c.remId, name, count: again, total: n };
    }
    // Comeback: failed it 3+ times this year, but the last 3 answers were all solid.
    if (again >= 3) {
      const last = c.history.filter((h) => inYear(h.date) && [AGAIN, HARD, GOOD, EASY].includes(h.score)).slice(-3);
      if (last.length === 3 && last.every((h) => h.score >= GOOD) && (!comeback || again > comeback.count)) {
        comeback = { id: c.remId, name, count: again, total: n };
      }
    }
    const doc = docOf(c.remId);
    if (doc) {
      const e = studyDocs.get(doc.id) ?? { id: doc.id, name: doc.name, count: 0 };
      e.count += n;
      studyDocs.set(doc.id, e);
    }
  }

  // Streaks over days with at least one review.
  const days = [...reviewsByDay.keys()].sort();
  let longestStreak = { length: 0, start: '', end: '' };
  let runStart = '';
  let run = 0;
  let prev: Date | null = null;
  for (const k of days) {
    const d = keyToDate(k);
    if (prev && Math.round((d.getTime() - prev.getTime()) / 86_400_000) === 1) run++;
    else {
      run = 1;
      runStart = k;
    }
    if (run > longestStreak.length) longestStreak = { length: run, start: runStart, end: k };
    prev = d;
  }
  let currentStreak = 0;
  if (isCurrentYear) {
    const cursor = new Date(now);
    // Today not done yet still keeps yesterday's streak alive.
    if (!reviewsByDay.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (reviewsByDay.has(dayKey(cursor))) {
      currentStreak++;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  // Study sessions: reviews less than 10 minutes apart belong together.
  times.sort((a, b) => a.t - b.t);
  type Sess = { start: number; minutes: number; reviews: number };
  let sessions = 0;
  let longestSession: Sess | null = null;
  let biggestSession: Sess | null = null;
  let latestNight: YearStats['latestNight'] = null;
  let latestScore = -1;
  for (let i = 0; i < times.length; ) {
    let j = i;
    while (j + 1 < times.length && times[j + 1].t - times[j].t < 10 * 60_000) j++;
    const sess = {
      start: times[i].t,
      minutes: Math.max(1, Math.round((times[j].t - times[i].t + times[j].ms) / 60_000)),
      reviews: j - i + 1,
    };
    sessions++;
    if (!longestSession || sess.minutes > longestSession.minutes) longestSession = sess;
    if (!biggestSession || sess.reviews > biggestSession.reviews) biggestSession = sess;
    i = j + 1;
  }
  // Latest-night review: the time of day furthest past 5 AM.
  for (const { t } of times) {
    const d = new Date(t);
    const score = ((d.getHours() + 19) % 24) * 60 + d.getMinutes();
    if (score > latestScore) {
      latestScore = score;
      latestNight = { date: t };
    }
  }
  if (latestNight && new Date(latestNight.date).getHours() >= 5 && new Date(latestNight.date).getHours() < 21) latestNight = null;

  const peakHour = argmax(byHour);
  const peakWeekday = argmax(byWeekday);
  const accuracy = reviews ? 1 - answers.again / reviews : 0;
  const minutesStudied = Math.round(ms / 60_000);

  const stats: Omit<YearStats, 'persona'> = {
    year,
    isCurrentYear,
    daysInPeriod,
    remsCreated,
    remsByMonth,
    peakMonth: argmax(remsByMonth),
    topWriteDocs: top(writeDocs, 5),
    firstRem,
    biggestWriteDay,
    docsCreated,
    wordsWritten,
    cardsCreated,
    sessions,
    longestSession,
    biggestSession,
    latestNight,
    comeback,
    reviews,
    minutesStudied,
    reviewsByDay,
    activeDays: reviewsByDay.size,
    longestStreak,
    currentStreak,
    bestDay: maxEntry(reviewsByDay),
    byHour,
    byWeekday,
    peakHour,
    peakWeekday,
    answers,
    accuracy,
    nemesis,
    mostReviewed,
    topStudyDocs: top(studyDocs, 5),
  };
  return { ...stats, persona: pickPersona(stats, cram) };
}

function pickPersona(s: Omit<YearStats, 'persona'>, cram: number): Persona {
  const traits: string[] = [];
  const h = s.peakHour;
  const nightOwl = s.reviews > 0 && (h >= 21 || h < 4);
  const earlyBird = s.reviews > 0 && h >= 5 && h < 10;
  if (nightOwl) traits.push('Night owl');
  if (earlyBird) traits.push('Early bird');
  if (s.longestStreak.length >= 30) traits.push(`${s.longestStreak.length}-day streak`);
  if (s.reviews >= 50 && s.accuracy >= 0.9) traits.push('Sharp memory');
  if (s.remsCreated > s.reviews * 1.5) traits.push('Builder');
  const weekend = s.byWeekday[5] + s.byWeekday[6];
  if (s.reviews >= 50 && weekend / s.reviews > 0.4) traits.push('Weekend warrior');
  // Cramming: lots of cram reviews, or a few days hold most of the reviews.
  const sortedDays = [...s.reviewsByDay.values()].sort((a, b) => b - a);
  const topShare = sortedDays.slice(0, Math.max(1, Math.ceil(sortedDays.length * 0.1))).reduce((a, b) => a + b, 0) / Math.max(1, s.reviews);
  const crammer = s.reviews >= 50 && (cram / s.reviews > 0.25 || topShare > 0.5);
  if (crammer) traits.push('Last-minute crammer');
  const consistent = s.activeDays / s.daysInPeriod > 0.6;
  if (consistent) traits.push('Consistent');

  if (s.reviews === 0 && s.remsCreated === 0)
    return { title: 'The Fresh Start', emoji: '🌱', blurb: 'A quiet year, and a blank page waiting for you. Next year is yours.', traits };
  if (s.longestStreak.length >= 60)
    return { title: 'The Unbreakable', emoji: '🔥', blurb: `You studied ${s.longestStreak.length} days in a row. Your memory has never been this well-maintained.`, traits };
  if (s.reviews >= 50 && s.accuracy >= 0.92)
    return { title: 'The Sharpshooter', emoji: '🎯', blurb: `You remembered ${Math.round(s.accuracy * 100)}% of everything you were asked. Forgetting curve? Never heard of it.`, traits };
  if (crammer)
    return { title: 'The Deadline Sprinter', emoji: '⚡', blurb: 'Quiet weeks, then huge bursts right when it mattered. You thrive under pressure.', traits };
  if (nightOwl)
    return { title: 'The Midnight Scholar', emoji: '🦉', blurb: `Your brain comes alive at ${fmtHour(h)}. While others slept, you were reviewing.`, traits };
  if (earlyBird)
    return { title: 'The Sunrise Learner', emoji: '🌅', blurb: `Most of your reviews happened around ${fmtHour(h)}. Knowledge with your morning coffee.`, traits };
  if (s.remsCreated > s.reviews * 1.5)
    return { title: 'The Architect', emoji: '🏛️', blurb: `You built ${s.remsCreated.toLocaleString()} new Rems this year. Your knowledge base is a city now.`, traits };
  if (consistent)
    return { title: 'The Steady Gardener', emoji: '🌿', blurb: 'A little every day, all year long. That is exactly how lasting memory grows.', traits };
  return { title: 'The Curious Explorer', emoji: '🧭', blurb: 'You wandered far and wide across your notes this year, learning as you went.', traits };
}

export function fmtHour(h: number) {
  const ampm = h < 12 ? 'AM' : 'PM';
  return `${h % 12 === 0 ? 12 : h % 12} ${ampm}`;
}

export function fmtDate(k: string | number, withYear = false) {
  const d = typeof k === 'string' ? keyToDate(k) : new Date(k);
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
}

function argmax(a: number[]) {
  let best = 0;
  for (let i = 1; i < a.length; i++) if (a[i] > a[best]) best = i;
  return best;
}

function maxEntry(m: Map<string, number>) {
  let best: { date: string; count: number } | null = null;
  for (const [date, count] of m) if (!best || count > best.count) best = { date, count };
  return best;
}

function top(m: Map<string, Ranked>, n: number) {
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, n);
}
