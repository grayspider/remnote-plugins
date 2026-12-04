import React, { useEffect, useMemo, useRef, useState } from 'react';
import { renderWidget, usePlugin, WidgetLocation } from '@remnote/plugin-sdk';
import '../style.css';
import '../lib/rem.css';
import {
  addReminder,
  deleteReminder,
  fmtWhen,
  loadReminders,
  parseWhen,
  quickPicks,
  REPEAT_LABELS,
  updateReminder,
  type Reminder,
  type Repeat,
} from '../lib/reminders';
import { richTextToName } from '../lib/text';

function SetReminder() {
  const plugin = usePlugin();
  const [remIds, setRemIds] = useState<string[]>([]);
  const [editId, setEditId] = useState<string | undefined>();
  const [label, setLabel] = useState('');
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState('');
  const [custom, setCustom] = useState('');
  const [repeat, setRepeat] = useState<Repeat>('none');
  const [existing, setExisting] = useState<Reminder[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const ctx = await plugin.widget.getWidgetContext<WidgetLocation.Popup>();
      const ids: string[] = ctx?.contextData?.remIds ?? (ctx?.focusedRemId ? [ctx.focusedRemId] : []);
      const edit: string | undefined = ctx?.contextData?.editId;
      setRemIds(ids);
      setEditId(edit);
      const rems = (await plugin.rem.findMany(ids)) ?? [];
      const t: Record<string, string> = {};
      for (const r of rems) t[r._id] = richTextToName(r.text, () => undefined) || 'Untitled Rem';
      setTexts(t);
      setLabel(ids.length > 1 ? `${ids.length} Rems: ${Object.values(t).slice(0, 2).join(', ')}…` : t[ids[0]] ?? '');
      const all = await loadReminders(plugin);
      setExisting(all.filter((r) => ids.includes(r.remId)));
      if (edit) {
        const r = all.find((x) => x.id === edit);
        if (r) setRepeat(r.repeat);
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    })();
  }, [plugin]);

  const parsed = useMemo(() => (typed ? parseWhen(typed) : null), [typed]);
  const customAt = custom ? new Date(custom).getTime() : NaN;
  const target = parsed?.getTime() ?? (isNaN(customAt) ? null : customAt);

  const save = async (at: number) => {
    if (at <= Date.now() - 60_000) {
      await plugin.app.toast('That time is in the past — pick a later one.');
      return;
    }
    if (editId) {
      await updateReminder(plugin, editId, { at, repeat });
    } else {
      for (const id of remIds) {
        await addReminder(plugin, { remId: id, text: texts[id] ?? '', at, repeat, source: 'manual' });
      }
    }
    await plugin.app.toast(`⏰ Reminder set for ${fmtWhen(at)}`);
    await plugin.widget.closePopup();
  };

  return (
    <div className="rr rr-pad">
      <div className="rr-title">
        <span className="rr-bell">⏰</span> {editId ? 'Change reminder' : 'Remind me about'}
      </div>
      <div className="rr-rem">{label || '…'}</div>

      {!editId && (
        <>
          <div className="rr-label">Quick picks</div>
          <div className="rr-chips">
            {quickPicks().map((p) => (
              <button key={p.label} className="rr-chip" onClick={() => save(p.at)} title={fmtWhen(p.at)}>
                {p.label}
                <small>{new Date(p.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</small>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="rr-label">Or type when</div>
      <input
        ref={inputRef}
        className="rr-input"
        placeholder="tomorrow 3pm · fri 9am · in 2 hours · dec 12 8:30am"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && target) save(target);
          if (e.key === 'Escape') plugin.widget.closePopup();
        }}
      />
      <div className={`rr-preview ${typed && !parsed ? 'rr-preview--bad' : ''}`}>
        {typed ? (parsed ? <>→ <b>{fmtWhen(parsed.getTime())}</b> · press Enter</> : 'Hmm, I can’t read that time yet') : ''}
      </div>

      <div className="rr-row" style={{ marginTop: 8 }}>
        <input
          type="datetime-local"
          className="rr-input"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            setTyped('');
          }}
        />
        <select className="rr-select" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
          {(Object.keys(REPEAT_LABELS) as Repeat[]).map((k) => (
            <option key={k} value={k}>{REPEAT_LABELS[k]}</option>
          ))}
        </select>
      </div>

      {existing.length > 0 && !editId && (
        <>
          <div className="rr-label">Already set</div>
          <div className="rr-existing">
            {existing.map((r) => (
              <div key={r.id}>
                <span>
                  {fmtWhen(r.at)}
                  {r.repeat !== 'none' ? ` · ${REPEAT_LABELS[r.repeat]}` : ''}
                  {r.source === 'todo' ? ' · from to-do date' : ''}
                </span>
                <button
                  className="rr-x"
                  title="Delete"
                  onClick={async () => {
                    await deleteReminder(plugin, r.id);
                    setExisting(existing.filter((x) => x.id !== r.id));
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="rr-actions">
        <button className="rr-btn rr-btn--ghost" onClick={() => plugin.widget.closePopup()}>Cancel</button>
        <button className="rr-btn rr-btn--primary" disabled={!target} onClick={() => target && save(target)}>
          {target ? `Remind me ${fmtWhen(target).replace(/^(\w)/, (c) => c.toLowerCase())}` : 'Pick a time'}
        </button>
      </div>
    </div>
  );
}

renderWidget(SetReminder);
