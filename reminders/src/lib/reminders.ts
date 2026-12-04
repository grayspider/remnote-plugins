/**
 * Reminder data model, storage helpers, natural-language time parsing and
 * formatting. Storage lives in RemNote's synced plugin storage, so reminders
 * follow you across devices.
 */
import type { RNPlugin } from '@remnote/plugin-sdk';

export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Reminder {
  id: string;
  remId: string;
  text: string; // snapshot of the Rem's text, for display
  at: number; // when to ring (ms)
  repeat: Repeat;
  createdAt: number;
  source: 'manual' | 'todo';
}

/** A reminder that has gone off and is waiting for the user to act on it. */
export interface Ring {
  ringId: string;
  reminderId: string;
  remId: string;
  text: string;
  at: number;
  source: 'manual' | 'todo';
}

export const KEYS = {
  reminders: 'reminders',
  rings: 'rings',
  todoSeen: 'todoSeen', // remId -> due time already handled for dated to-dos
} as const;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export async function loadReminders(plugin: RNPlugin): Promise<Reminder[]> {
  return (await plugin.storage.getSynced<Reminder[]>(KEYS.reminders)) ?? [];
}
export async function saveReminders(plugin: RNPlugin, list: Reminder[]) {
  await plugin.storage.setSynced(KEYS.reminders, [...list].sort((a, b) => a.at - b.at));
}
export async function loadRings(plugin: RNPlugin): Promise<Ring[]> {
  return (await plugin.storage.getSynced<Ring[]>(KEYS.rings)) ?? [];
}
export async function saveRings(plugin: RNPlugin, rings: Ring[]) {
  await plugin.storage.setSynced(KEYS.rings, rings);
}

export async function addReminder(plugin: RNPlugin, r: Omit<Reminder, 'id' | 'createdAt'>) {
  const list = await loadReminders(plugin);
  const rem: Reminder = { ...r, id: uid(), createdAt: Date.now() };
  await saveReminders(plugin, [...list, rem]);
  return rem;
}

export async function deleteReminder(plugin: RNPlugin, id: string) {
  const list = await loadReminders(plugin);
  await saveReminders(plugin, list.filter((r) => r.id !== id));
}

export async function updateReminder(plugin: RNPlugin, id: string, patch: Partial<Reminder>) {
  const list = await loadReminders(plugin);
  await saveReminders(plugin, list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
}

// ---------------------------------------------------------------- repeats

export function nextOccurrence(at: number, repeat: Repeat, after = Date.now()): number | null {
  if (repeat === 'none') return null;
  const d = new Date(at);
  let guard = 0;
  do {
    if (repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
    else if (repeat === 'weekdays') {
      do d.setDate(d.getDate() + 1);
      while (d.getDay() === 0 || d.getDay() === 6);
    }
  } while (d.getTime() <= after && ++guard < 5000);
  return d.getTime();
}

export const REPEAT_LABELS: Record<Repeat, string> = {
  none: 'Doesn’t repeat',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
};

// ---------------------------------------------------------------- parsing

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const prefixIndex = (list: string[], w: string) => (w.length >= 3 ? list.findIndex((x) => x.startsWith(w)) : -1);

/** Finds a time of day like "3pm", "3:30 pm", "15:45", "noon". */
export function parseTimeOfDay(s: string): { h: number; m: number } | null {
  const t = s.toLowerCase();
  if (/\bnoon\b/.test(t)) return { h: 12, m: 0 };
  if (/\bmidnight\b/.test(t)) return { h: 0, m: 0 };
  let m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|a|p)\b/);
  if (m) {
    let h = +m[1] % 12;
    if (m[3].startsWith('p')) h += 12;
    const min = m[2] ? +m[2] : 0;
    if (h < 24 && min < 60) return { h, m: min };
  }
  m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) return { h: +m[1], m: +m[2] };
  return null;
}

/**
 * Natural-language "when": "in 20 min", "tomorrow 3pm", "fri 9am",
 * "next monday", "tonight", "dec 12 2pm", "12/25", "2026-12-25 08:00".
 * Returns null when nothing date/time-like was found.
 */
export function parseWhen(input: string, now = new Date(), defaultHour = 9): Date | null {
  const s = input.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return null;

  // Relative: in 20 min / in 2 hours / in 3 days / 2h / 45m
  const rel = s.match(/^(?:in\s+)?(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|week|weeks)$/);
  if (rel) {
    const n = parseFloat(rel[1]);
    const u = rel[2][0];
    const ms = u === 'm' ? 60e3 : u === 'h' ? 3600e3 : u === 'd' ? 86400e3 : 7 * 86400e3;
    return new Date(now.getTime() + n * ms);
  }
  const relWord = s.match(/^in\s+(an?|one)\s+(minute|hour|day|week)$/);
  if (relWord) return parseWhen(`in 1 ${relWord[2]}`, now, defaultHour);
  if (/^in\s+(half an hour|30 ?min)/.test(s)) return new Date(now.getTime() + 30 * 60e3);

  const time = parseTimeOfDay(s);
  let day: Date | null = null;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (/\b(today|tonight|this evening|this afternoon|this morning)\b/.test(s)) day = base;
  else if (/\b(tomorrow|tmrw|tmr|tom)\b/.test(s)) day = new Date(base.getTime() + 86400e3);
  else if (/\bnext week\b/.test(s)) {
    day = new Date(base);
    day.setDate(day.getDate() + ((8 - day.getDay()) % 7 || 7)); // next Monday
  }

  // Weekday names: "fri", "next monday"
  if (!day) {
    for (const w of s.split(' ')) {
      const i = prefixIndex(DAYS, w.replace(/[^a-z]/g, ''));
      if (i >= 0 && !MONTHS.some((mo) => mo.startsWith(w) && w.length >= 3 && mo !== 'may')) {
        day = new Date(base);
        let add = (i - day.getDay() + 7) % 7;
        if (add === 0 && (/\bnext\b/.test(s) || !time || time.h * 60 + time.m <= now.getHours() * 60 + now.getMinutes())) add = 7;
        day.setDate(day.getDate() + add);
        break;
      }
    }
  }

  // Explicit dates: 2026-12-25, 12/25(/2026), dec 25, 25 dec
  if (!day) {
    let m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    if (m) day = new Date(+m[1], +m[2] - 1, +m[3]);
    if (!day && (m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
      const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
      day = new Date(y, +m[1] - 1, +m[2]);
      if (!m[3] && day < base) day.setFullYear(y + 1);
    }
    if (!day) {
      const words = s.split(' ');
      for (let i = 0; i < words.length; i++) {
        const mi = prefixIndex(MONTHS, words[i].replace(/[^a-z]/g, ''));
        if (mi < 0) continue;
        const after = words[i + 1]?.match(/^(\d{1,2})(st|nd|rd|th)?$/);
        const before = words[i - 1]?.match(/^(\d{1,2})(st|nd|rd|th)?$/);
        const dnum = after ? +after[1] : before ? +before[1] : null;
        if (!dnum) continue;
        const yearWord = words.slice(i + 1, i + 4).find((w) => /^\d{4}$/.test(w));
        day = new Date(yearWord ? +yearWord : now.getFullYear(), mi, dnum);
        if (!yearWord && day < base) day.setFullYear(day.getFullYear() + 1);
        break;
      }
    }
  }

  if (!day && !time) return null;
  if (!day) {
    // Only a time: today if still ahead, otherwise tomorrow.
    day = new Date(base);
    if (time!.h * 60 + time!.m <= now.getHours() * 60 + now.getMinutes()) day.setDate(day.getDate() + 1);
  }
  let h = time?.h;
  let m = time?.m ?? 0;
  if (h === undefined) {
    if (/\btonight\b/.test(s)) h = 20;
    else if (/\bevening\b/.test(s)) h = 18;
    else if (/\bafternoon\b/.test(s)) h = 14;
    else if (/\bmorning\b/.test(s)) h = 9;
    else h = defaultHour;
  }
  const out = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  return out;
}

// ---------------------------------------------------------------- display

export function fmtWhen(t: number, now = Date.now()): string {
  const d = new Date(t);
  const today = new Date(now);
  const dayDiff = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
      86400e3
  );
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (dayDiff === 0) return `Today at ${time}`;
  if (dayDiff === 1) return `Tomorrow at ${time}`;
  if (dayDiff === -1) return `Yesterday at ${time}`;
  if (dayDiff > 1 && dayDiff < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })} at ${time}`;
  return `${d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  })} at ${time}`;
}

export function fmtRelative(t: number, now = Date.now()): string {
  const diff = t - now;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60e3);
  let txt: string;
  if (mins < 1) txt = 'less than a minute';
  else if (mins < 60) txt = `${mins} min`;
  else if (mins < 60 * 24) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    txt = m && h < 5 ? `${h}h ${m}m` : `${h}h`;
  } else txt = `${Math.round(mins / 1440)} day${Math.round(mins / 1440) === 1 ? '' : 's'}`;
  return diff >= 0 ? `in ${txt}` : `${txt} ago`;
}

/** Quick picks offered in the "set reminder" and snooze menus. */
export function quickPicks(now = new Date()): { label: string; at: number }[] {
  const at = (d: number, h: number, m = 0) => {
    const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, m);
    return x.getTime();
  };
  const picks = [
    { label: 'In 20 min', at: now.getTime() + 20 * 60e3 },
    { label: 'In 1 hour', at: now.getTime() + 60 * 60e3 },
  ];
  if (now.getHours() < 17) picks.push({ label: 'This evening', at: at(0, 18) });
  else if (now.getHours() < 20) picks.push({ label: 'Tonight', at: at(0, 21) });
  picks.push({ label: 'Tomorrow morning', at: at(1, 9) });
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  picks.push({ label: 'Next Monday', at: at(toMonday, 9) });
  return picks;
}
