/**
 * Runs inside the plugin's always-loaded index widget while RemNote is open:
 * fires due reminders and keeps dated to-dos in sync with reminders.
 */
import { BuiltInPowerupCodes, type RNPlugin } from '@remnote/plugin-sdk';
import {
  KEYS,
  loadReminders,
  loadRings,
  nextOccurrence,
  parseTimeOfDay,
  saveReminders,
  saveRings,
  uid,
  type Reminder,
  type Ring,
} from './reminders';
import { richTextToName } from './text';

export const SETTINGS = {
  todo: 'todo-reminders',
  todoTime: 'todo-time',
  chime: 'chime',
  desktop: 'desktop-notifications',
} as const;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "December 4th, 2026" (a daily document's title) -> Date at midnight. */
export function parseDailyDocTitle(title: string): Date | null {
  const m = title.trim().toLowerCase().match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]);
  return mi < 0 ? null : new Date(+m[3], mi, +m[2]);
}

function notifyDesktop(title: string, body: string) {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body, tag: body.slice(0, 60) });
    }
  } catch {
    // Not available in this context (e.g. sandboxed): the in-app alert still shows.
  }
}

/** Fires every reminder that is due. Returns how many rang. */
export async function fireDue(plugin: RNPlugin): Promise<number> {
  const now = Date.now();
  const list = await loadReminders(plugin);
  const due = list.filter((r) => r.at <= now);
  if (!due.length) return 0;

  const rings = await loadRings(plugin);
  const keep: Reminder[] = list.filter((r) => r.at > now);
  const newRings: Ring[] = [];
  for (const r of due) {
    newRings.push({ ringId: uid(), reminderId: r.id, remId: r.remId, text: r.text, at: r.at, source: r.source });
    const next = nextOccurrence(r.at, r.repeat, now);
    if (next) keep.push({ ...r, at: next });
  }
  // Save the reminder list first so another device doesn't fire them again.
  await saveReminders(plugin, keep);
  await saveRings(plugin, [...rings, ...newRings]);
  for (const r of due) if (r.source === 'todo') await markTodoSeen(plugin, r.remId, r.at);

  if (await plugin.settings.getSetting<boolean>(SETTINGS.desktop)) {
    for (const r of newRings) notifyDesktop('⏰ RemNote reminder', r.text || 'Reminder');
  }
  await plugin.app.toast(
    newRings.length === 1 ? `⏰ ${newRings[0].text || 'Reminder'}` : `⏰ ${newRings.length} reminders are due`
  );
  return newRings.length;
}

/**
 * Turns unfinished to-dos that mention a date (a link to a daily document)
 * into reminders, at a time written in the to-do ("3pm") or the default time.
 */
export async function syncTodoReminders(plugin: RNPlugin) {
  const enabled = await plugin.settings.getSetting<boolean>(SETTINGS.todo);
  const list = await loadReminders(plugin);
  const manual = list.filter((r) => r.source !== 'todo');
  if (!enabled) {
    if (manual.length !== list.length) await saveReminders(plugin, manual);
    return;
  }

  const defaultTime = parseTimeOfDay((await plugin.settings.getSetting<string>(SETTINGS.todoTime)) || '9:00') ?? { h: 9, m: 0 };
  const seen = (await plugin.storage.getSynced<Record<string, number>>(KEYS.todoSeen)) ?? {};
  const todoPowerup = await plugin.powerup.getPowerupByCode(BuiltInPowerupCodes.Todo);
  const todos = todoPowerup ? await todoPowerup.taggedRem() : [];

  const wanted = new Map<string, { at: number; text: string }>();
  const lookupCache = new Map<string, string>();
  for (const rem of todos) {
    if ((await rem.getTodoStatus()) !== 'Unfinished') continue;
    const refs = (Array.isArray(rem.text) ? rem.text : []).filter(
      (el: any) => el && typeof el === 'object' && el.i === 'q' && typeof el._id === 'string'
    ) as { _id: string }[];
    let date: Date | null = null;
    for (const ref of refs) {
      let title = lookupCache.get(ref._id);
      if (title === undefined) {
        const target = await plugin.rem.findOne(ref._id);
        title = target ? richTextToName(target.text, () => undefined) : '';
        lookupCache.set(ref._id, title);
      }
      date = parseDailyDocTitle(title);
      if (date) break;
    }
    if (!date) continue;
    const text = richTextToName(rem.text, (id) => {
      const t = lookupCache.get(id);
      return t !== undefined ? [t] : undefined;
    });
    const t = parseTimeOfDay(text) ?? defaultTime;
    const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), t.h, t.m).getTime();
    wanted.set(rem._id, { at, text });
  }

  const existing = new Map(list.filter((r) => r.source === 'todo').map((r) => [r.remId, r]));
  const next: Reminder[] = [...manual];
  let changed = false;
  for (const [remId, w] of wanted) {
    if (seen[remId] === w.at) continue; // already rang for this date
    const ex = existing.get(remId);
    if (ex && ex.at === w.at && ex.text === w.text) next.push(ex);
    else {
      next.push({ id: ex?.id ?? uid(), remId, text: w.text, at: w.at, repeat: 'none', createdAt: Date.now(), source: 'todo' });
      changed = true;
    }
  }
  // Finished to-dos and removed dates drop their pending reminder.
  for (const remId of existing.keys()) if (!wanted.has(remId) || seen[remId] === wanted.get(remId)!.at) changed = true;
  if (changed || next.length !== list.length) await saveReminders(plugin, next);
}

/** Remember that a dated to-do already rang, so it isn't re-created. */
export async function markTodoSeen(plugin: RNPlugin, remId: string, at: number) {
  const seen = (await plugin.storage.getSynced<Record<string, number>>(KEYS.todoSeen)) ?? {};
  seen[remId] = at;
  await plugin.storage.setSynced(KEYS.todoSeen, seen);
}
