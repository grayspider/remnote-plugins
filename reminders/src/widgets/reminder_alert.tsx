import React, { useEffect, useState } from 'react';
import { renderWidget, usePlugin } from '@remnote/plugin-sdk';
import '../style.css';
import '../lib/rem.css';
import { addReminder, fmtRelative, fmtWhen, loadRings, quickPicks, saveRings, type Ring } from '../lib/reminders';
import { useStore } from '../lib/useStore';
import { playChime } from '../lib/chime';
import { SETTINGS } from '../lib/scheduler';

function Alert() {
  const plugin = usePlugin();
  const { rings, loaded, refresh } = useStore(plugin, 1500);
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => {
    plugin.settings.getSetting<boolean>(SETTINGS.chime).then((on) => on !== false && playChime());
  }, [plugin]);

  // Nothing left to show: close.
  useEffect(() => {
    if (loaded && rings.length === 0) plugin.widget.closePopup();
  }, [loaded, rings.length, plugin]);

  const remove = async (ringIds: string[]) => {
    const current = await loadRings(plugin);
    await saveRings(plugin, current.filter((r) => !ringIds.includes(r.ringId)));
    await refresh();
  };

  const done = async (r: Ring) => {
    const rem = await plugin.rem.findOne(r.remId);
    if (rem && (await rem.isTodo())) await rem.setTodoStatus('Finished');
    await remove([r.ringId]);
  };

  const snooze = async (r: Ring, at: number) => {
    await addReminder(plugin, { remId: r.remId, text: r.text, at, repeat: 'none', source: 'manual' });
    await plugin.app.toast(`Snoozed until ${fmtWhen(at)}`);
    setMenu(null);
    await remove([r.ringId]);
  };

  const open = async (r: Ring) => {
    const rem = await plugin.rem.findOne(r.remId);
    if (!rem) {
      await plugin.app.toast('That Rem no longer exists.');
      return remove([r.ringId]);
    }
    await remove([r.ringId]);
    await plugin.widget.closePopup();
    await plugin.window.openRem(rem);
  };

  const now = Date.now();
  const snoozes = [{ label: 'In 10 min', at: now + 10 * 60e3 }, ...quickPicks(new Date(now)).filter((p) => p.label !== 'In 20 min')];

  return (
    <div className="rr" onClick={() => setMenu(null)}>
      <div className="rr-alert-head">
        <span className="rr-bell rr-bell--ring" style={{ fontSize: 34 }}>⏰</span>
        <div>
          <h2>{rings.length > 1 ? `${rings.length} reminders` : 'Reminder'}</h2>
          <p>{new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p>
        </div>
      </div>
      {rings.map((r, i) => {
        const late = now - r.at > 5 * 60e3;
        return (
          <div key={r.ringId} className="rr-ring" style={{ animationDelay: `${i * 80}ms` }}>
            <div className="rr-ring-text">{r.text || 'Untitled Rem'}</div>
            <div className="rr-ring-meta">
              {late ? <span className="rr-late">Missed · was due {fmtWhen(r.at)} ({fmtRelative(r.at)})</span> : `Due ${fmtWhen(r.at)}`}
              {r.source === 'todo' ? ' · to-do' : ''}
            </div>
            <div className="rr-ring-btns">
              <button className="rr-btn rr-btn--ok rr-btn--sm" onClick={() => done(r)}>✓ Done</button>
              <button
                className={`rr-btn rr-btn--sm ${menu === r.ringId ? 'rr-btn--on' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu(menu === r.ringId ? null : r.ringId);
                }}
              >
                💤 Snooze {menu === r.ringId ? '▴' : '▾'}
              </button>
              <button className="rr-btn rr-btn--sm" onClick={() => open(r)}>↗ Open</button>
              <button className="rr-btn rr-btn--ghost rr-btn--sm" onClick={() => remove([r.ringId])}>Dismiss</button>
            </div>
            {menu === r.ringId && (
              <div className="rr-chips rr-snooze-row" onClick={(e) => e.stopPropagation()}>
                {snoozes.map((sn) => (
                  <button key={sn.label} className="rr-chip" onClick={() => snooze(r, sn.at)} title={fmtWhen(sn.at)}>
                    {sn.label}
                    <small>{new Date(sn.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {rings.length > 1 && (
        <div className="rr-alert-foot">
          <button className="rr-btn rr-btn--ghost rr-btn--sm" onClick={() => remove(rings.map((r) => r.ringId))}>
            Dismiss all
          </button>
        </div>
      )}
      {rings.length <= 1 && <div style={{ height: 10 }} />}
    </div>
  );
}

renderWidget(Alert);
