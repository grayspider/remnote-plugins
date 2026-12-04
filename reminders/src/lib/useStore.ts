import { useCallback, useEffect, useState } from 'react';
import type { RNPlugin } from '@remnote/plugin-sdk';
import { loadReminders, loadRings, type Reminder, type Ring } from './reminders';

/** Reminders + rings from synced storage, refreshed every couple of seconds. */
export function useStore(plugin: RNPlugin, intervalMs = 2000) {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [rings, setRings] = useState<Ring[]>([]);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    const [r, g] = await Promise.all([loadReminders(plugin), loadRings(plugin)]);
    setReminders(r);
    setRings(g);
    setLoaded(true);
  }, [plugin]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, intervalMs);
    return () => clearInterval(t);
  }, [refresh, intervalMs]);
  return { reminders, rings, loaded, refresh };
}

/** Re-render every `ms` so relative times ("in 5 min") stay fresh. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
