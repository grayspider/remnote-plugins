import { declareIndexPlugin, type ReactRNPlugin, SelectionType, WidgetLocation } from '@remnote/plugin-sdk';
import '../style.css';
import '../index.css';
import { loadRings } from '../lib/reminders';
import { fireDue, SETTINGS, syncTodoReminders } from '../lib/scheduler';

let tick: ReturnType<typeof setInterval> | undefined;
let todoTick: ReturnType<typeof setInterval> | undefined;

async function openSetReminder(plugin: ReactRNPlugin) {
  const sel = await plugin.editor.getSelectedRem();
  let remIds: string[] = sel?.type === SelectionType.Rem ? sel.remIds : [];
  if (!remIds.length) {
    const focused = await plugin.focus.getFocusedRem();
    if (focused) remIds = [focused._id];
  }
  if (!remIds.length) {
    await plugin.app.toast('Click into a Rem (or select some) first, then set a reminder.');
    return;
  }
  await plugin.widget.openPopup('set_reminder', { remIds }, true);
}

async function onActivate(plugin: ReactRNPlugin) {
  await plugin.settings.registerBooleanSetting({
    id: SETTINGS.todo,
    title: 'Remind me about to-dos with a date',
    description: 'Unfinished to-dos that link to a date (like [[Tomorrow]]) ring on that day.',
    defaultValue: true,
  });
  await plugin.settings.registerStringSetting({
    id: SETTINGS.todoTime,
    title: 'Time for dated to-dos',
    description: 'Used when the to-do doesn’t mention a time itself (e.g. 9:00 or 8:30am).',
    defaultValue: '9:00',
  });
  await plugin.settings.registerBooleanSetting({
    id: SETTINGS.chime,
    title: 'Play a chime when a reminder rings',
    defaultValue: true,
  });
  await plugin.settings.registerBooleanSetting({
    id: SETTINGS.desktop,
    title: 'Also show desktop notifications (if allowed)',
    defaultValue: true,
  });

  await plugin.app.registerWidget('set_reminder', WidgetLocation.Popup, { dimensions: { height: 'auto', width: 460 } });
  await plugin.app.registerWidget('reminder_alert', WidgetLocation.Popup, { dimensions: { height: 'auto', width: 480 } });
  await plugin.app.registerWidget('reminders_list', WidgetLocation.RightSidebar, {
    dimensions: { height: 'auto', width: '100%' },
    widgetTabTitle: 'Reminders',
    widgetTabIcon: 'https://cdn.jsdelivr.net/npm/@tabler/icons@2.47.0/icons/alarm.svg',
  });
  await plugin.app.registerWidget('reminders_list', WidgetLocation.Popup, { dimensions: { height: 'auto', width: 460 } });

  await plugin.app.registerCommand({
    id: 'remind-me',
    name: 'Remind me about this Rem',
    description: 'Set a reminder on the Rem your cursor is in (or the selected Rems)',
    keyboardShortcut: 'mod+alt+r',
    action: () => openSetReminder(plugin),
  });
  await plugin.app.registerCommand({
    id: 'show-reminders',
    name: 'Show my reminders',
    keyboardShortcut: 'mod+alt+shift+r',
    action: () => plugin.widget.openPopup('reminders_list', undefined, true),
  });

  // Ring anything that came due while RemNote was closed.
  const startup = async () => {
    await syncTodoReminders(plugin).catch(console.error);
    const fired = await fireDue(plugin).catch(() => 0);
    if (fired || (await loadRings(plugin)).length) await plugin.widget.openPopup('reminder_alert');
  };
  setTimeout(startup, 3000);

  let busy = false;
  tick = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      if ((await fireDue(plugin)) > 0) await plugin.widget.openPopup('reminder_alert');
    } catch (e) {
      console.error('[reminders]', e);
    } finally {
      busy = false;
    }
  }, 15_000);
  todoTick = setInterval(() => syncTodoReminders(plugin).catch(console.error), 2 * 60_000);
}

async function onDeactivate(_: ReactRNPlugin) {
  clearInterval(tick);
  clearInterval(todoTick);
}

declareIndexPlugin(onActivate, onDeactivate);
