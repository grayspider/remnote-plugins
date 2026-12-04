import React, { useCallback, useEffect, useRef, useState } from 'react';
import { renderWidget, usePlugin, type PluginRem as RemObject } from '@remnote/plugin-sdk';
import '../style.css';
import '../lib/graph.css';
import { buildGraph, buildTree, richTextRefs, richTextToName, type DotRem, type FlatRem, type GraphLink, type GraphNode } from '../lib/buildTree';
import { GraphView } from '../lib/GraphView';
import { Loading } from '../lib/Loading';

interface Loaded {
  nodes: GraphNode[];
  links: GraphLink[];
  dots: Map<string, DotRem[]>;
  totalRems: number;
}

const BATCH = 150;

function BubbleMap() {
  const plugin = usePlugin();
  const remsRef = useRef(new Map<string, RemObject>());
  const [data, setData] = useState<Loaded | null>(null);
  const [status, setStatus] = useState({ message: 'Reading your knowledge base…', progress: 0 });
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setData(null);
    setError(undefined);
    try {
      setStatus({ message: 'Reading your knowledge base…', progress: 0.02 });
      const all = await plugin.rem.getAll();
      const byId = new Map(all.map((r) => [r._id, r]));
      remsRef.current = byId;

      // Only Rems with children (or at the top level) can be folders/documents
      // worth drawing, so only those need the slower per-Rem checks.
      const candidates = all.filter((r) => r.parent === null || (r.children?.length ?? 0) > 0);
      const flags = new Map<string, { doc: boolean; folder: boolean; powerup: boolean }>();
      for (let i = 0; i < candidates.length; i += BATCH) {
        const chunk = candidates.slice(i, i + BATCH);
        const res = await Promise.all(
          chunk.map(async (r) => {
            const [doc, folder, powerup] = await Promise.all([
              r.isDocument(),
              r.isFolder(),
              r.parent === null ? r.isPowerup() : Promise.resolve(false),
            ]);
            return [r._id, { doc, folder, powerup }] as const;
          })
        );
        for (const [id, f] of res) flags.set(id, f);
        setStatus({
          message: `Sorting folders and documents… ${Math.min(i + BATCH, candidates.length).toLocaleString()} / ${candidates.length.toLocaleString()}`,
          progress: 0.05 + 0.9 * ((i + BATCH) / Math.max(1, candidates.length)),
        });
      }

      setStatus({ message: 'Building the graph…', progress: 0.97 });
      const lookupText = (id: string) => byId.get(id)?.text;
      const flat: FlatRem[] = all.map((r) => {
        const f = flags.get(r._id);
        const isStruct = !!f && (f.folder || f.doc);
        const front = richTextToName(r.text, lookupText);
        const back = isStruct ? '' : richTextToName(r.backText, lookupText);
        return {
          id: r._id,
          parent: r.parent,
          name: back ? `${front} → ${back}` : front,
          kind: f?.folder ? 'folder' : f?.doc ? 'document' : 'rem',
          // Built-in system Rems (powerups) and their internals are left out.
          hidden: !!f?.powerup && !isStruct,
          refs: richTextRefs(r.backText, richTextRefs(r.text)),
        };
      });
      const tree = buildTree(flat, 'Knowledge Base');
      const { nodes, links, dots } = buildGraph(flat, tree);
      setData({ nodes, links, dots, totalRems: tree.total });
    } catch (e) {
      setError(`Couldn't load your Rems: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [plugin]);

  useEffect(() => {
    load();
  }, [load]);

  const open = useCallback(
    async (id: string) => {
      const rem = remsRef.current.get(id) ?? (await plugin.rem.findOne(id));
      if (!rem) return;
      await plugin.widget.closePopup();
      await plugin.window.openRem(rem);
    },
    [plugin]
  );

  return (
    <div className="kg-root" style={{ height: '100%' }}>
      {data ? (
        <GraphView nodes={data.nodes} links={data.links} dots={data.dots} totalRems={data.totalRems} onOpen={open} onRefresh={load} />
      ) : (
        <Loading message={status.message} progress={status.progress} error={error} />
      )}
    </div>
  );
}

renderWidget(BubbleMap);
