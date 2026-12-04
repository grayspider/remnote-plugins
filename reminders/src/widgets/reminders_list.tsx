import React, { useState } from 'react';
import { renderWidget, usePlugin } from '@remnote/plugin-sdk';
import '../style.css';
import '../lib/rem.css';
import { deleteReminder, fmtRelative, REPEAT_LABELS, type Reminder } from '../lib/reminders';
import { useNow, useStore } from '../lib/useStore';

function groupOf(at: number, now: number) {
  const d = new Date(at);
  const t = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(t)) / 86400e3);
  if (at < now) return 'Overdue';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 7) return 'This week';
  return 'Later';
}
const ORDER = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later'];

function List() {
  const plugin = usePlugin();
  const { reminders, rings, loaded, refresh } = useStore(plugin, 3000);
  const now = useNow(20_000);
  const [notif, setNotif] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));

  const open = async (remId: string) => {
    const rem = await plugin.rem.findOne(remId);
    if (rem) await plugin.window.openRem(rem);
    else await plugin.app.toast('That Rem no longer exists.');
  };

  const groups = new Map<string, Reminder[]>();
  for (const r of reminders) {
    const g = groupOf(r.at, now);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(r);
  }

  const timeLabel = (r: Reminder) => {
    const d = new Date(r.at);
    const g = groupOf(r.at, now);
    if (g === 'Today' || g === 'Overdue' || g === 'Tomorrow') return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleDateString(undefined, g === 'This week' ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  };

  return (
    <div className="rr rr-list">
      <div className="rr-list-head">
        <h3>⏰ Reminders</h3>
        <button
          className="rr-btn rr-btn--primary rr-btn--sm"
          onClick={async () => {
            const focused = await plugin.focus.getFocusedRem();
            if (!focused) return plugin.app.toast('Click into a Rem first, then press + again.');
            await plugin.widget.openPopup('set_reminder', { remIds: [focused._id] }, true);
          }}
        >
          + New
        </button>
      </div>

      {rings.length > 0 && (
        <button className="rr-btn rr-btn--sm" style={{ width: '100%', marginBottom: 4 }} onClick={() => plugin.widget.openPopup('reminder_alert')}>
          🔔 {rings.length} ringing — show
        </button>
      )}

      {loaded && reminders.length === 0 && (
        <div className="rr-empty">
          <div>🌙</div>
          No reminders yet.
          <br />
          Put your cursor in a Rem and press <span className="rr-kbd">Ctrl/⌘+Alt+R</span>.
        </div>
      )}

      {ORDER.filter((g) => groups.has(g)).map((g) => (
        <div key={g}>
          <div className={`rr-group ${g === 'Overdue' ? 'rr-group--late' : ''}`}>{g}</div>
          {groups.get(g)!.map((r, i) => (
            <div key={r.id} className={`rr-item ${g === 'Overdue' ? 'rr-item--late' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
              <div className="rr-item-time">{timeLabel(r)}</div>
              <div className="rr-item-body" onClick={() => open(r.remId)} title="Open Rem">
                <div className="rr-item-text">{r.text || 'Untitled Rem'}</div>
                <div className="rr-item-sub">
                  <span>{fmtRelative(r.at, now)}</span>
                  {r.repeat !== 'none' && <span className="rr-badge">↻ {REPEAT_LABELS[r.repeat]}</span>}
                  {r.source === 'todo' && <span className="rr-badge">to-do</span>}
                </div>
              </div>
              <div className="rr-item-actions">
                <button
                  className="rr-icon"
                  title="Change time"
                  onClick={() => plugin.widget.openPopup('set_reminder', { remIds: [r.remId], editId: r.id }, true)}
                >
                  ✎
                </button>
                <button
                  className="rr-icon"
                  title="Delete"
                  onClick={async () => {
                    await deleteReminder(plugin, r.id);
                    refresh();
                  }}
                >
                  🗑
                </button>
              </div>
            </div>
          ))}
        </div>
      ))}

      <div className="rr-foot">
        {notif === 'default' && (
          <button
            className="rr-btn rr-btn--sm"
            onClick={async () => {
              try {
                setNotif(await Notification.requestPermission());
              } catch {
                setNotif('unsupported');
              }
            }}
          >
            🔔 Enable desktop notifications
          </button>
        )}
        {notif === 'granted' && <span>🔔 Desktop notifications are on.</span>}
        {(notif === 'denied' || notif === 'unsupported') && <span>Reminders pop up inside RemNote (desktop notifications aren’t available here).</span>}
        <span>Reminders ring while RemNote is open; missed ones show up when you come back.</span>
      </div>
    </div>
  );
}

renderWidget(List);
