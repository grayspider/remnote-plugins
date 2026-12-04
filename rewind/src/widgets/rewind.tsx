import React, { useEffect, useMemo, useState } from 'react';
import { renderWidget, usePlugin } from '@remnote/plugin-sdk';
import '../style.css';
import '../lib/rewind.css';
import { activeYears, computeStats, type InCard, type InRem } from '../lib/stats';
import { buildSlides } from '../lib/Slides';
import { Story } from '../lib/Story';
import { richTextToName } from '../lib/text';

interface Data {
  rems: InRem[];
  cards: InCard[];
  docs: Map<string, string>; // id -> name of every document
  parent: Map<string, string | null>;
}

const BATCH = 150;

function Rewind() {
  const plugin = usePlugin();
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState({ msg: 'Gathering your year…', p: 0.02 });
  const [error, setError] = useState<string>();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [index, setIndex] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const [all, cards] = await Promise.all([plugin.rem.getAll(), plugin.card.getAll()]);
        setStatus({ msg: 'Reading your Rems…', p: 0.1 });
        const byId = new Map(all.map((r) => [r._id, r]));
        const lookup = (id: string) => byId.get(id)?.text;

        // Only check document status where it matters: ancestors of Rems
        // with children (documents always have content worth crediting).
        const candidates = all.filter((r) => (r.children?.length ?? 0) > 0);
        const docs = new Map<string, string>();
        for (let i = 0; i < candidates.length; i += BATCH) {
          const chunk = candidates.slice(i, i + BATCH);
          const res = await Promise.all(chunk.map((r) => r.isDocument()));
          chunk.forEach((r, j) => res[j] && docs.set(r._id, richTextToName(r.text, lookup) || 'Untitled'));
          setStatus({
            msg: `Finding your documents… ${Math.min(i + BATCH, candidates.length).toLocaleString()} / ${candidates.length.toLocaleString()}`,
            p: 0.1 + 0.85 * ((i + BATCH) / Math.max(1, candidates.length)),
          });
        }
        const rems: InRem[] = all.map((r) => {
          const front = richTextToName(r.text, lookup);
          const back = richTextToName(r.backText, lookup);
          return { id: r._id, parent: r.parent, createdAt: r.createdAt, name: back ? `${front} → ${back}` : front };
        });
        const inCards: InCard[] = cards.map((c) => ({
          id: c._id,
          remId: c.remId,
          createdAt: c.createdAt,
          history: (c.repetitionHistory ?? []).map((h) => ({ date: h.date, score: h.score, responseTime: h.responseTime, isCram: h.isCram })),
        }));
        const parent = new Map(all.map((r) => [r._id, r.parent]));
        const years = activeYears(rems, inCards);
        if (years.length && !years.includes(new Date().getFullYear())) setYear(years[0]);
        setData({ rems, cards: inCards, docs, parent });
      } catch (e) {
        setError(`Couldn't read your knowledge base: ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
  }, [plugin]);

  const years = useMemo(() => (data ? activeYears(data.rems, data.cards) : []), [data]);

  const stats = useMemo(() => {
    if (!data) return null;
    const memo = new Map<string, string | null>();
    // Nearest document at or above a Rem.
    const docIdOf = (id: string): string | null => {
      const path: string[] = [];
      let cur: string | null = id;
      let res: string | null = null;
      while (cur) {
        if (memo.has(cur)) { res = memo.get(cur)!; break; }
        path.push(cur);
        if (data.docs.has(cur)) { res = cur; break; }
        cur = data.parent.get(cur) ?? null;
        if (path.length > 5000) break;
      }
      for (const p of path) memo.set(p, res);
      return res;
    };
    return computeStats(
      data.rems,
      data.cards,
      year,
      (id) => {
        const d = docIdOf(id);
        return d ? { id: d, name: data.docs.get(d)! } : null;
      },
      (id) => data.docs.has(id)
    );
  }, [data, year]);

  const slides = useMemo(
    () =>
      stats
        ? buildSlides(stats, {
            years,
            onYear: (y) => { setYear(y); setIndex(0); },
            onStart: () => setIndex(1),
            onRestart: () => setIndex(0),
          })
        : [],
    [stats, years]
  );

  if (!stats) {
    return (
      <div className="rw-loading" style={{ height: '100%', minHeight: 600 }}>
        {error ? <div className="rw-error">{error}</div> : (
          <>
            <div className="rw-loading-year">{year}</div>
            <div>{status.msg}</div>
            <div className="rw-loading-bar"><div style={{ width: `${Math.round(status.p * 100)}%` }} /></div>
          </>
        )}
      </div>
    );
  }
  return (
    <div style={{ height: '100%', minHeight: 600, position: 'relative' }}>
      <Story slides={slides} index={index} setIndex={setIndex} />
    </div>
  );
}

renderWidget(Rewind);
